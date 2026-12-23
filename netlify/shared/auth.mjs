// Contrôle d'accès commun à toutes les fonctions de l'espace connecté.
// La sécurité repose ici, côté serveur : les pages /espace/ ne contiennent aucune donnée.
import { getUser } from '@netlify/identity'

export const ROLES = ['admin', 'esat', 'client']

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Renvoie { email, roles, role } ou lève une HttpError 401/403.
export async function requireUser(allowedRoles = ROLES) {
  const user = await getUser()
  if (!user) throw new HttpError(401, 'Connexion requise.')
  const roles = (user.roles ?? []).filter((r) => ROLES.includes(r))
  if (!roles.some((r) => allowedRoles.includes(r))) {
    throw new HttpError(403, "Votre compte n'a pas accès à cette fonction.")
  }
  // Rôle principal, par ordre de priorité.
  const role = ROLES.find((r) => roles.includes(r))
  return { id: user.id, email: (user.email ?? '').toLowerCase(), roles, role }
}
