import { listTasks } from "@/lib/coding/workspace";

/** コーディング課題の一覧 */
export async function GET() {
  return Response.json(await listTasks());
}
