import type { NextRequest } from "next/server";
import { handleDiscovery } from "@/lib/server/discovery";
type Context = { params: Promise<{ slug: string }> };
export async function POST(request: NextRequest, context: Context) {
  return handleDiscovery(request, "views", (await context.params).slug);
}
