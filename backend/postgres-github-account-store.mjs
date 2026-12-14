export class PostgresGitHubAccountStore {
  constructor({ pool }) { if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL query pool is required."); this.pool = pool; }
  async listForUser(userId, limit = 100) {
    const result = await this.pool.query(
      "SELECT id, login, account_type, connected_at, revoked_at FROM github_accounts WHERE user_id = $1 AND revoked_at IS NULL ORDER BY connected_at DESC LIMIT $2",
      [userId, Math.min(Math.max(Number(limit) || 100, 1), 100)]
    );
    return result.rows.map(row => ({ id: row.id, login: row.login, accountType: row.account_type, connectedAt: row.connected_at, revokedAt: row.revoked_at }));
  }
  async getForUser(userId, accountId) {
    const result = await this.pool.query(
      "SELECT id, user_id, installation_id, login, account_type, connected_at, revoked_at FROM github_accounts WHERE user_id = $1 AND id = $2 LIMIT 1",
      [userId, accountId]
    );
    const row = result.rows[0];
    return row ? { id: row.id, userId: row.user_id, installationId: row.installation_id, login: row.login, accountType: row.account_type, connectedAt: row.connected_at, revokedAt: row.revoked_at } : null;
  }
}
