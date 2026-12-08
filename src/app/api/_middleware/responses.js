/**
 * Utilitários para respostas de API
 */
import { NextResponse } from "next/server";
export function json(data, options) {
    return NextResponse.json({ sucesso: true, data }, {
        status: options?.status || 200,
        headers: options?.headers,
    });
}
export function erro(mensagem, options) {
    return NextResponse.json({
        sucesso: false,
        erro: mensagem,
        code: options?.code || "ERROR",
    }, {
        status: options?.status || 500,
        headers: options?.headers,
    });
}
export function validacaoErro(erros, options) {
    return NextResponse.json({
        sucesso: false,
        erro: "Erro de validação",
        code: "VALIDATION_ERROR",
        erros,
    }, {
        status: 400,
        headers: options?.headers,
    });
}
export function proibido() {
    return NextResponse.json({
        sucesso: false,
        erro: "Acesso proibido",
        code: "FORBIDDEN",
    }, {
        status: 403,
    });
}
