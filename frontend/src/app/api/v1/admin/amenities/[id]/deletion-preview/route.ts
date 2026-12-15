import { NextRequest } from "next/server";
import { handleAdmin } from "@/lib/server/admin";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  return handleAdmin(request, "amenities", (await context.params).id, false, true);
}
