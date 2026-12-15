import { approveTask } from "./task-domain.mjs";

export class PostgresTaskStore {
  constructor({ pool }) {
    if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool with transaction support is required.");
    this.pool = pool;
  }
  async createDraft(task) {
    await this.pool.query(
      "INSERT INTO tasks(id,user_id,github_account_id,repository_id,repository_full_name,project_type,task_description,plan_text,plan_sha256,status,created_at,approved_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft',$10,NULL)",
      [task.id,task.userId,task.githubAccountId,task.repositoryId,task.repositoryFullName,task.projectType,task.taskDescription??task.plan,task.plan,task.planDigest,task.createdAt]
    );
    return task;
  }
  async listForUser(userId, limit = 50) {
    const result = await this.pool.query(
      "SELECT id,github_account_id,repository_id,repository_full_name,project_type,task_description,plan_text,plan_sha256,status,created_at,approved_at FROM tasks WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2",
      [userId,Math.min(Math.max(Number(limit)||50,1),100)]
    );
    return result.rows.map(row => this.#map(row,userId));
  }
  async getForUser(userId, taskId) {
    const result = await this.pool.query(
      "SELECT id,user_id,github_account_id,repository_id,repository_full_name,project_type,task_description,plan_text,plan_sha256,status,created_at,approved_at FROM tasks WHERE user_id=$1 AND id=$2 LIMIT 1",
      [userId,taskId]
    );
    return result.rows[0] ? this.#map(result.rows[0],userId) : null;
  }
  #map(row,userId) {
    return Object.freeze({id:String(row.id),userId:userId??String(row.user_id),githubAccountId:String(row.github_account_id),repositoryId:String(row.repository_id),repositoryFullName:row.repository_full_name,projectType:row.project_type,taskDescription:row.task_description??"",plan:row.plan_text,planDigest:row.plan_sha256,status:row.status,createdAt:new Date(row.created_at).toISOString(),approvedAt:row.approved_at?new Date(row.approved_at).toISOString():null});
  }
  async approveForUser({ userId, taskId, approval }) {
    const client=await this.pool.connect();
    try {
      await client.query("BEGIN");
      const selected=await client.query("SELECT id,user_id,github_account_id,repository_id,repository_full_name,project_type,task_description,plan_text,plan_sha256,status,created_at,approved_at FROM tasks WHERE user_id=$1 AND id=$2 FOR UPDATE",[userId,taskId]);
      if(!selected.rows[0]) { const error=new Error("Task not found."); error.statusCode=404; throw error; }
      const task=this.#map(selected.rows[0],userId);
      const approved=approveTask(task,approval);
      await client.query("UPDATE tasks SET status='approved',approved_at=now() WHERE id=$1 AND user_id=$2",[taskId,userId]);
      await client.query("INSERT INTO task_approvals(id,task_id,user_id,github_account_id,repository_id,plan_sha256,approved_at,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,now(),now()+interval '24 hours')",[taskId,userId,approved.githubAccountId,approved.repositoryId,approved.planDigest]);
      await client.query("COMMIT");
      return Object.freeze({...approved,approvedAt:new Date().toISOString()});
    } catch(error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally { client.release(); }
  }
}
