import { NextRequest } from "next/server";
import { handleAuth } from "@/lib/server/auth";
export async function PUT(request: NextRequest) { return handleAuth(request, "photo"); }
