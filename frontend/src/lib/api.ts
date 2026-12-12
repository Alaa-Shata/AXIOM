import type { CommandResult } from './types'

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message)
  }
}

let onLoggedOut = () => {}
export const whenLoggedOut = (handler: () => void) => { onLoggedOut = handler }

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('The CyberGuard backend is not answering. Check that it is still running.', 0)
  }
}

export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const response = await send(method, path, body)
  const data = await response.json().catch(() => null)
  if (response.ok) return data as T
  if (response.status === 401 && path !== '/login') onLoggedOut()
  throw new ApiError(data?.detail ?? `The backend answered with an error (${response.status}).`, response.status, data?.code)
}

/** A refused valve command is a normal answer that says which layer stopped it. */
export async function sendCommand(command: string): Promise<CommandResult> {
  const response = await send('POST', '/valve', { command })
  const data = await response.json().catch(() => null)
  if (data && typeof data.accepted === 'boolean') return data
  throw new ApiError(data?.detail ?? `The backend answered with an error (${response.status}).`, response.status)
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
