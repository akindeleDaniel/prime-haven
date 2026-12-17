import type { NextRequest } from "next/server";
import { handleAdmin } from "@/lib/server/admin";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  return handleAdmin(request, "agents", (await context.params).id, false, false, true);
}
