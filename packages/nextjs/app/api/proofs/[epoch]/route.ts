import { NextRequest, NextResponse } from "next/server";
import * as fs from "fs";
import * as path from "path";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ epoch: string }> }
) {
  const { epoch } = await params;

  try {
    const proofsPath = path.join(process.cwd(), "proofs", `epoch-${epoch}.json`);

    if (!fs.existsSync(proofsPath)) {
      return NextResponse.json(
        { error: "Proofs not found for this epoch" },
        { status: 404 }
      );
    }

    const data = JSON.parse(fs.readFileSync(proofsPath, "utf-8"));
    return NextResponse.json(data);
  } catch (error) {
    console.error("Error loading proofs:", error);
    return NextResponse.json(
      { error: "Failed to load proofs" },
      { status: 500 }
    );
  }
}
