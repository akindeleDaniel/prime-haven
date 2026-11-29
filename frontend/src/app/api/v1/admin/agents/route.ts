import type { NextRequest } from "next/server";
import { handleAuth } from "@/lib/server/auth";

export function POST(request: NextRequest) { return handleAuth(request, "create-agent"); }

import { handleAdmin } from "@/lib/server/admin";
export function GET(request: NextRequest) { return handleAdmin(request, "agents"); }
