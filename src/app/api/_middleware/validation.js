export function validarCamposObrigatorios(dados, campos) {
    const erros = [];
    campos.forEach((campo) => {
        const valor = dados[campo];
        if (valor === null || valor === undefined || valor === "") {
            erros.push({
                field: campo,
                message: `${campo} é obrigatório`,
            });
        }
    });
    return erros;
}
export function validarComSchema(dados, validadores) {
    const erros = [];
    Object.entries(validadores).forEach(([campo, validador]) => {
        const resultado = validador(dados[campo]);
        if (resultado !== true) {
            erros.push({
                field: campo,
                message: resultado,
            });
        }
    });
    return {
        valid: erros.length === 0,
        errors: erros,
    };
}
