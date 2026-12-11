import { NextRequest } from "next/server";
import { handleAuth } from "@/lib/server/auth";
export async function POST(request: NextRequest) { return handleAuth(request, "photo-authorize"); }
