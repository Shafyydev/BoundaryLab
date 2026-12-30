/**
 * Permission downgrade fault injection.
 *
 * Calls the fixture's admin endpoint to change a user's role
 * server-side while that user's browser session remains active.
 */

export type Role = "admin" | "read-only";

export interface DowngradeResult {
  readonly userId: string;
  readonly previousRole: Role;
  readonly newRole: Role;
}

/**
 * Applies a server-side permission downgrade via the fixture admin endpoint.
 * The caller's browser session and cookies are unaffected.
 *
 * Throws if the downgrade request fails or returns an unexpected status.
 */
export async function applyPermissionDowngrade(
  baseUrl: string,
  userId: string,
  newRole: Role
): Promise<DowngradeResult> {
  const response = await fetch(`${baseUrl}/admin/downgrade`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, newRole }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "(no body)");
    throw new Error(
      `Permission downgrade failed: HTTP ${response.status} — ${text}`
    );
  }
  const data: unknown = await response.json();
  if (
    typeof data !== "object" ||
    data === null ||
    typeof (data as Record<string, unknown>)["previousRole"] !== "string" ||
    typeof (data as Record<string, unknown>)["newRole"] !== "string"
  ) {
    throw new Error(`Permission downgrade: unexpected response shape`);
  }
  const d = data as Record<string, string>;
  return {
    userId,
    previousRole: d["previousRole"] as Role,
    newRole: d["newRole"] as Role,
  };
}
