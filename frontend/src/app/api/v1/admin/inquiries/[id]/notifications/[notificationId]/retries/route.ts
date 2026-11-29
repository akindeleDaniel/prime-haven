import type { NextRequest } from "next/server";
import { handleInquiries } from "@/lib/server/inquiries";
type Context = { params: Promise<{ id: string; notificationId: string }> };
export async function POST(request: NextRequest, context: Context) {
  const params = await context.params;
  return handleInquiries(request, "retry", params.id, params.notificationId);
}
