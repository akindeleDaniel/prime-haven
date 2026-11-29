import type { NextRequest } from "next/server";
import { handleInquiries } from "@/lib/server/inquiries";
export async function POST(request: NextRequest) {
  return handleInquiries(request, "submit");
}
