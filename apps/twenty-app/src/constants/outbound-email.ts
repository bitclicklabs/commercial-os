// Tanda 26 — valores de los SELECT de outboundEmail (bandeja de salida). El runtime escribe
// registros con EXACTAMENTE estos valores: no cambiarlos sin cambiar también el runtime.
export enum OutboundEmailKind {
  FOLLOW_UP = 'FOLLOW_UP',
  RECONNECT = 'RECONNECT',
  REPLY = 'REPLY',
  MEETING = 'MEETING',
}

export enum OutboundEmailStatus {
  DRAFT = 'DRAFT',
  READY = 'READY',
  SENDING = 'SENDING',
  SENT = 'SENT',
  DISCARDED = 'DISCARDED',
}
