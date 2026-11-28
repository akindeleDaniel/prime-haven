import type { NextRequest } from "next/server";
import { handleDiscovery } from "@/lib/server/discovery";
export async function GET(request: NextRequest) {
  return handleDiscovery(request, "amenities");
}
