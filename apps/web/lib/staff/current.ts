import { cookies } from 'next/headers'
import { checkStaffAccess, PAYLOAD_TOKEN_COOKIE, SUBMISSIONS_ROLE, type StaffAccess } from './payload-session'

/** The CMS login token of the person making this request, if any. */
export async function currentPayloadToken(): Promise<string | undefined> {
  return (await cookies()).get(PAYLOAD_TOKEN_COOKIE)?.value
}

/** The staff access of the person making this request (their CMS login cookie). Staff role only unless roles are given. */
export async function currentStaffAccess(allowedRoles: readonly string[] = [SUBMISSIONS_ROLE]): Promise<StaffAccess> {
  return checkStaffAccess(await currentPayloadToken(), fetch, allowedRoles)
}
