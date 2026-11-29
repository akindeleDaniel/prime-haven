import type { NextRequest } from "next/server";
import { handleInquiries } from "@/lib/server/inquiries";
export async function GET(request: NextRequest) {
  return handleInquiries(request, "adminList");
}
