import { FunctionsHttpError } from '@supabase/supabase-js'
import type { ProjectRole } from './database.types'
import { frenchError } from './format'
import { supabase } from './supabase'

export type SendInvitationResult = { invitation_id: string; email_sent: boolean; link: string }

/** Appelle l'Edge Function qui crée l'invitation et envoie l'e-mail. */
export async function sendInvitation(projectId: string, email: string, role: Exclude<ProjectRole, 'owner'>) {
  const { data, error } = await supabase.functions.invoke<SendInvitationResult>('send-invitation', {
    body: { project_id: projectId, email: email.trim().toLowerCase(), role },
  })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null)
      throw new Error(body?.error ?? 'Impossible d’envoyer l’invitation')
    }
    throw new Error(frenchError(error.message))
  }
  return data!
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function inviteLinkUrl(token: string) {
  return `${window.location.origin}/rejoindre/${token}`
}
