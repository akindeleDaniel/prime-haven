import type { NextRequest } from "next/server";
import { handleDiscovery } from "@/lib/server/discovery";
type Context = { params: Promise<{ slug: string }> };
export async function GET(request: NextRequest, context: Context) {
  return handleDiscovery(request, "similar", (await context.params).slug);
}
