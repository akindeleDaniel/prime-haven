import type { NextRequest } from "next/server";
import { handleInquiries } from "@/lib/server/inquiries";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: NextRequest, context: Context) {
  const params = await context.params;
  return handleInquiries(request, "notes", params.id);
}
export async function POST(request: NextRequest, context: Context) {
  const params = await context.params;
  return handleInquiries(request, "addNote", params.id);
}
