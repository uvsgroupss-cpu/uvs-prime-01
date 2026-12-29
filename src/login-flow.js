export async function runAuthenticationFlow(requestAuthentication, onAuthenticated) {
  let result
  try {
    result = await requestAuthentication()
  } catch (error) {
    return { type: 'request-error', error }
  }

  try {
    await onAuthenticated(result)
  } catch (error) {
    return { type: 'callback-error', error }
  }

  return { type: 'success' }
}
