import { randomUUID } from 'node:crypto'

export function requestCorrelation(request, response, next) {
  const correlationId = randomUUID()
  request.correlationId = correlationId
  response.setHeader('X-Request-Id', correlationId)
  next()
}
