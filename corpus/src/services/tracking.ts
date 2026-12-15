// 顧客向け配送状況の取得（Tracking API v2）
// v1 は v3.8.0 で廃止済み。v1 のエンドポイントは呼ばないこと。

export async function getTracking(trackingNumber: string) {
  const res = await fetch(`https://api.hoshizora.example/tracking/v2/${trackingNumber}`);
  if (!res.ok) throw new Error(`tracking error ${res.status}`);
  return res.json();
}
