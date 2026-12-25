// Every error hither raises itself carries a `code`, so a caller can tell them
// apart without reading the message. Errors from the storage underneath, such
// as a full or denied Web Storage area, pass through as they are.

type Code = "EINVAL" | "EISDIR" | "ENOTDIR" | "EEXIST" | "ECORRUPT"

function coded<Failure extends Error>(error: Failure, code: Code) {
  return Object.assign(error, { code })
}

export { coded }
