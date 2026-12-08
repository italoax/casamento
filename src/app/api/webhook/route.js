/**
 * WEBHOOK ROUTE - /api/webhook
 *
 * Recebe webhooks de pagamentos do Asaas.
 * Processa eventos como:
 * - PAYMENT_CONFIRMED / PAYMENT_RECEIVED (aprovado)
 * - PAYMENT_OVERDUE / PAYMENT_REFUNDED / PAYMENT_CHARGEBACK_REQUESTED
 *
 * Implementa idempotência para evitar duplicação de processamento.
 * Se o webhook for retransmitido, detecta e retorna a mesma resposta.
 *
 * POST /api/webhook - Processa webhook
 * OPTIONS /api/webhook - CORS preflight
 */
import { errorJson, json } from "@/lib/http";
import { env } from "@/lib/env";
import { logPayment, normalizeStatus, updateSaleStatusByPayment } from "@/lib/payment";
import { Security, SafeLog } from "@/lib/security";
import { db, queryOne } from "@/lib/db";
import { decryptEmail } from "@/lib/auth/encryption";
import { enviarAvisoAdminPresente, enviarCartaoRecusado, enviarComprovanteAprovado } from "@/lib/email/site-emails";
import * as crypto from "crypto";
export const runtime = "nodejs";
function safeEmail(value) {
    // Descriptografa email com fallback se falhar
    try {
        return decryptEmail(String(value || ""));
    }
    catch {
        return String(value || "");
    }
}
/**
 * Tabela para garantir idempotência - evita processar o mesmo webhook duas vezes
 * O Asaas reenvia webhooks (fila sequencial) enquanto não receber resposta 200
 */
async function ensureIdempotencyTable() {
    await db()
        .execute(`CREATE TABLE IF NOT EXISTS webhook_idempotency (
    id INT AUTO_INCREMENT PRIMARY KEY,
    idempotency_key VARCHAR(255) NOT NULL UNIQUE,
    gateway_payment_id VARCHAR(80),
    event_type VARCHAR(50),
    processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    response_status INT,
    response_body JSON,
    INDEX idx_key (idempotency_key),
    INDEX idx_payment_id (gateway_payment_id),
    INDEX idx_processed_at (processed_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
        .catch(() => undefined);
}
/**
 * Gera chave de idempotência a partir do pagamento ID + evento + status
 * Previne processar o mesmo evento de pagamento múltiplas vezes
 */
function generateIdempotencyKey(paymentId, event, status) {
    const input = `${paymentId}:${event}:${status}`;
    return crypto.createHash("sha256").update(input).digest("hex");
}
/**
 * Verifica se webhook foi processado antes
 * Retorna a resposta anterior se já foi processado
 */
async function isWebhookProcessed(key) {
    const record = await queryOne("SELECT response_status, response_body FROM webhook_idempotency WHERE idempotency_key = ? LIMIT 1", [key]).catch(() => null);
    if (!record) {
        return { processed: false, status: 0, body: null };
    }
    try {
        const body = record.response_body ? JSON.parse(record.response_body) : null;
        return { processed: true, status: record.response_status, body };
    }
    catch {
        return { processed: true, status: record.response_status, body: null };
    }
}
/**
 * Registra webhook processado (para idempotência)
 */
async function recordWebhookProcessed(key, paymentId, eventType, responseStatus, responseBody) {
    await db()
        .execute("INSERT INTO webhook_idempotency (idempotency_key, gateway_payment_id, event_type, response_status, response_body) VALUES (?, ?, ?, ?, ?)", [key, paymentId, eventType, responseStatus, JSON.stringify(responseBody)])
        .catch(() => undefined);
}
/**
 * Marca o comprovante como enviado de forma atômica.
 * Retorna true só para quem virou a flag de 0 para 1 (e deve enviar o e-mail).
 */
async function claimComprovante(paymentId) {
    const [res] = await db()
        .execute("UPDATE vendas SET comprovante_enviado = 1 WHERE gateway_payment_id = ? AND COALESCE(comprovante_enviado, 0) = 0", [paymentId])
        .catch(() => [null]);
    return Boolean(res && res.affectedRows > 0);
}
export async function OPTIONS(request) {
    // Responde a CORS preflight
    const origin = request.headers.get("origin");
    return new Response(null, {
        status: 204,
        headers: Security.corsHeaders(origin, request.url),
    });
}
/**
 * POST Handler - Processa webhooks do Asaas
 *
 * Fluxo:
 * 1. Valida CORS origin
 * 2. Verifica token de autenticação (timing-safe comparison)
 * 3. Rate limiting por IP
 * 4. Parse JSON
 * 5. Verifica idempotência (se já processou antes)
 * 6. Processa pagamento
 * 7. Envia emails de confirmação
 * 8. Registra para idempotência
 */
export async function POST(request) {
    const origin = request.headers.get("origin");
    const corsHeaders = Security.corsHeaders(origin, request.url);
    // Não validamos Origin aqui: webhook é servidor-a-servidor (o Asaas envia um
    // header Origin próprio, que reprovaria no check de CORS e devolveria 403).
    // A proteção do webhook é o token configurado no painel (ASAAS_WEBHOOK_TOKEN).
    try {
        // 1. Validar webhook token. O Asaas envia o token cadastrado no header
        // "asaas-access-token". Falha FECHADA: sem ASAAS_WEBHOOK_TOKEN configurado, o
        // webhook fica desabilitado — impede que alguém forje "pagamento confirmado"
        // caso o token seja removido por engano.
        const expected = env("ASAAS_WEBHOOK_TOKEN");
        const provided = request.headers.get("asaas-access-token") || "";
        if (!expected) {
            SafeLog.error("WEBHOOK", "ASAAS_WEBHOOK_TOKEN não configurado — webhook desabilitado por segurança.");
            return errorJson("Webhook não configurado.", 503, { headers: corsHeaders });
        }
        if (!Security.constantTimeCompare(provided.trim(), expected.trim())) {
            const clientIp = Security.clientIp(request);
            SafeLog.warn("WEBHOOK", `Tentativa não autorizada do IP ${clientIp}`);
            return errorJson("Não autorizado", 403, { headers: corsHeaders });
        }
        // 2. Rate limiting - evita que um atacante envie muitos webhooks
        const clientIp = Security.clientIp(request);
        if (!Security.checkRateLimit(`webhook:${clientIp}`, 100, 60)) {
            return errorJson("Muitas requisições", 429, { headers: corsHeaders });
        }
        // 3. Parse payload. O Asaas valida a URL no cadastro com um POST de teste;
        // respondemos 200 a esse "ping" para o registro do webhook passar.
        const payload = (await request.json().catch(() => null));
        if (!payload) {
            return json({ sucesso: true, status: "ping" }, 200, { headers: corsHeaders });
        }
        // O Asaas envia { event, payment: { id, status, externalReference, ... } }.
        const payment = (payload.payment || {});
        const paymentId = String(payment.id || "");
        const event = String(payload.event || "");
        const detail = String(payment.status || event || "PENDING");
        if (!paymentId) {
            return json({ sucesso: true, status: "ping" }, 200, { headers: corsHeaders });
        }
        // 4. Verifica idempotência - retorna resposta anterior se já foi processado
        await ensureIdempotencyTable();
        const idempotencyKey = generateIdempotencyKey(paymentId, event, detail);
        const cached = await isWebhookProcessed(idempotencyKey);
        if (cached.processed) {
            SafeLog.info("WEBHOOK", `Webhook duplicado (idempotência): ${paymentId}`);
            return json(cached.body || { sucesso: true, status: "cached" }, cached.status || 200, { headers: corsHeaders });
        }
        // 5. Processa webhook - atualiza status da venda.
        // O estoque é liquidado dentro de updateSaleStatusByPayment (idempotente):
        // aprovado -> reserva vira venda; rejeitado/expirado -> devolve a reserva.
        const status = normalizeStatus(detail || event);
        // Status antes deste evento: o aviso de cartão recusado só vale na transição
        // pendente -> rejeitado (não em estorno/chargeback de um pagamento já aprovado).
        const anterior = await queryOne("SELECT status FROM vendas WHERE gateway_payment_id = ? LIMIT 1", [paymentId]).catch(() => null);
        const statusAnterior = String(anterior?.status || "").toLowerCase();
        const saiuDePendente = ["", "pending", "in_process"].includes(statusAnterior);
        const sale = await updateSaleStatusByPayment(paymentId, status, detail);
        // 6. Log sem expor dados sensíveis
        await logPayment({
            tipo: String(sale?.payment_method || "asaas"),
            status: status === "approved" ? "sucesso" : status,
            mensagem: `Webhook Asaas: ${event || detail}`,
            gateway_payment_id: paymentId,
            external_reference: payment.externalReference || payload.custom_id || null,
            nome_comprador: sale?.nome_comprador ? String(sale.nome_comprador) : null,
            itens: sale?.itens ? String(sale.itens) : null,
            valor: sale?.valor_total != null ? Number(sale.valor_total) : null,
            payload: null,
        });
        const response = { sucesso: true, status };
        if (sale?.email) {
            const email = safeEmail(sale.email);
            const nome = String(sale.nome_comprador || "Convidado");
            const itens = String(sale.itens || "");
            const total = Number(sale.valor_total || 0);
            // Claim atômico do envio (0 -> 1): evita comprovante duplicado quando dois
            // eventos de aprovação (CONFIRMED/RECEIVED) chegam ao mesmo tempo, ou quando
            // a rota de cartão já enviou o comprovante.
            const podeEnviarComprovante = status === "approved" && Number(sale.comprovante_enviado || 0) !== 1
                ? await claimComprovante(paymentId)
                : false;
            if (podeEnviarComprovante) {
                void enviarComprovanteAprovado({ email, nome, itens, total });
                void enviarAvisoAdminPresente({
                    email,
                    nome,
                    itens,
                    total,
                    metodo: String(sale.payment_method || "asaas"),
                    status: "aprovado",
                });
            }
            else if (status === "rejected" && saiuDePendente && String(sale.payment_method || "") === "cartao") {
                void enviarCartaoRecusado({ email, nome, motivo: detail, itens, total });
            }
        }
        // 7. Registrar sucesso para idempotência
        await recordWebhookProcessed(idempotencyKey, paymentId, event, 200, response);
        return json(response, 200, { headers: corsHeaders });
    }
    catch (error) {
        SafeLog.error("WEBHOOK", error);
        return errorJson("Falha interna no webhook", 500, { headers: corsHeaders });
    }
}
