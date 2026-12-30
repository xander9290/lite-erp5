/** Error cuyo mensaje se puede mostrar al usuario. */
export class UserError extends Error {}

/** Aviso que el usuario puede aceptar volviendo a guardar con `confirmed`. */
export class ConfirmError extends Error {}
