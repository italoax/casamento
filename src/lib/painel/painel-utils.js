export function digits(value) {
    return String(value || "").replace(/\D+/g, "");
}
export function normalizePhone(value) {
    let d = digits(value);
    if (d.length > 11 && d.startsWith("55"))
        d = d.slice(2);
    if (d.length > 11)
        d = d.slice(-11);
    return d;
}
export function formatPhone(value) {
    const d = normalizePhone(value);
    if (d.length === 11)
        return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10)
        return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return String(value || "-");
}
export function whatsappUrl(value, nome) {
    const d = normalizePhone(value);
    if (![10, 11].includes(d.length))
        return "";
    const msg = `Olá, ${String(nome || "") || "tudo bem"}! Tudo bem? Passando para lembrar de confirmar sua presença no casamento da Emanuelle e do Ítalo. 💛`;
    return `https://wa.me/55${d}?text=${encodeURIComponent(msg)}`;
}
export function formatCpf(value) {
    const d = digits(value);
    if (d.length !== 11)
        return String(value || "-");
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}
export function labelStatus(status) {
    const s = String(status || "pendente").toLowerCase();
    if (s === "confirmado")
        return "Confirmado";
    if (s === "recusado")
        return "Não irei";
    if (["approved", "paid", "received", "confirmed", "received_in_cash"].includes(s))
        return "Aprovado";
    if (["pending", "in_process"].includes(s))
        return "Pendente";
    if (["rejected", "refused", "failed", "overdue", "cancelled", "canceled"].includes(s))
        return "Recusado";
    if (s === "1")
        return "Aprovado";
    if (s === "0")
        return "Pendente";
    return s || "Pendente";
}
export function contarIdades(lista) {
    const texto = String(lista || "");
    const total = { adulto: 0, c0_5: 0, c6_10: 0 };
    const partes = texto.split(/\r?\n|,|;/).map((p) => p.trim()).filter(Boolean);
    for (const parte of partes) {
        const faixaCrianca = parte.match(/\((?:crian[cç]a)\s*([^)]*)\)\s*$/i)?.[1]?.toLowerCase() || "";
        if (faixaCrianca) {
            if (faixaCrianca.includes("0-5") || faixaCrianca.includes("0 a 5") || faixaCrianca.includes("0/5"))
                total.c0_5++;
            else
                total.c6_10++;
            continue;
        }
        const idade = parte.match(/(?:^|\D)(\d{1,2})\s*(?:anos?|a\b)/i)?.[1];
        if (!idade) {
            total.adulto++;
            continue;
        }
        const n = Number(idade);
        if (n <= 5)
            total.c0_5++;
        else if (n <= 10)
            total.c6_10++;
        else
            total.adulto++;
    }
    return total;
}
