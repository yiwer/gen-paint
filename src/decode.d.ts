/** Parse one UTF-8 JSON value, rejecting duplicate names, invalid Unicode and inexact integers. */
export function decodeJSON(input: string | Uint8Array): unknown
