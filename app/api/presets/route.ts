import { PRESETS } from "@/lib/presets";

/** プリセット質問（正解の根拠・採点基準つき）。ベンチマークスクリプトから使う */
export function GET() {
  return Response.json(PRESETS);
}
