import type { NextRequest } from "next/server";
import { handleDiscovery } from "@/lib/server/discovery";
type Context = { params: Promise<{ slug: string }> };
export async function GET(request: NextRequest, context: Context) {
  return handleDiscovery(request, "detail", (await context.params).slug);
}
