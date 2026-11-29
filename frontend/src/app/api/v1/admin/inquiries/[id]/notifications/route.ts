import type { NextRequest } from "next/server";
import { handleInquiries } from "@/lib/server/inquiries";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: NextRequest, context: Context) {
  const params = await context.params;
  return handleInquiries(request, "notifications", params.id);
}
