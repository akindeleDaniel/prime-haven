import type { NextRequest } from "next/server";
import { handleAdmin } from "@/lib/server/admin";
export function GET(request: NextRequest) { return handleAdmin(request, "settings"); }
export function PATCH(request: NextRequest) { return handleAdmin(request, "settings"); }
