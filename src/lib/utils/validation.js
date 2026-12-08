/**
 * Validação de email - Versão segura (RFC 5322 simplificado)
 */
export function validarEmail(email) {
    if (!email || email.length > 254)
        return false;
    // Regex RFC 5322 simplificado mas mais seguro
    const re = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
    if (!re.test(email))
        return false;
    // Validações adicionais
    const [local, domain] = email.split("@");
    if (local.length > 64)
        return false; // Local part muito longo
    if (local.startsWith(".") || local.endsWith("."))
        return false; // Começa/termina com ponto
    if (local.includes(".."))
        return false; // Pontos consecutivos
    if (domain.includes(".."))
        return false; // Pontos consecutivos no domínio
    if (domain.split(".").some(p => p.length === 0))
        return false; // Partes vazias
    return true;
}
export function validarCPF(cpf) {
    const cleaned = cpf.replace(/\D/g, "");
    if (cleaned.length !== 11)
        return false;
    // Verifica se todos os dígitos são iguais
    if (/^(\d)\1{10}$/.test(cleaned))
        return false;
    // Calcula primeiro dígito verificador
    let sum = 0;
    for (let i = 0; i < 9; i++) {
        sum += parseInt(cleaned[i]) * (10 - i);
    }
    let digit1 = 11 - (sum % 11);
    digit1 = digit1 > 9 ? 0 : digit1;
    if (digit1 !== parseInt(cleaned[9]))
        return false;
    // Calcula segundo dígito verificador
    sum = 0;
    for (let i = 0; i < 10; i++) {
        sum += parseInt(cleaned[i]) * (11 - i);
    }
    let digit2 = 11 - (sum % 11);
    digit2 = digit2 > 9 ? 0 : digit2;
    return digit2 === parseInt(cleaned[10]);
}
export function validarTelefone(telefone) {
    const cleaned = telefone.replace(/\D/g, "");
    return cleaned.length >= 10 && cleaned.length <= 11;
}
export function validarNomeCompleto(nome) {
    const parts = nome.trim().split(/\s+/).filter(Boolean);
    return parts.length >= 2;
}
