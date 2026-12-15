export type Preset = {
  label: string;
  question: string;
  /** この質問で何を観察するとよいか */
  point: string;
  /** 正解の根拠となる箇所（このファイルのこの文字列を含むチャンクが取れれば「検索成功」）。検索精度の評価に使う */
  gold: { path: string; text: string }[];
  /** 自動採点用: 正しい回答に含まれているべき語（正規表現）。すべて含まれていれば正解とみなす */
  expect: string[];
};

export const PRESETS: Preset[] = [
  {
    label: "完全一致の識別子",
    question: "エラーコード E-4031 が出たらどう対処すればいい？",
    point:
      "資料には E-4013・E-4031・E-4301 と見た目の似たコードが並んでいます。ベクトル検索は「意味の近さ」で探すため、記号や数字の1文字違いを区別するのが苦手です。grep は文字列が一致するかどうかだけを見るので一発で当たります。",
    gold: [
      { path: "engineering/error-codes.md", text: "**E-4031**" },
    ],
    expect: ["ラベル再発行", "ステータスページ"],
  },
  {
    label: "網羅的な列挙",
    question: "MAX_RETRY_COUNT を使っているファイルをすべて挙げて、それぞれ何回リトライするか教えて",
    point:
      "RAG は類似度の上位 k 件しか LLM に渡さないので、該当箇所が k 件より多い・散らばっていると取りこぼします。grep は該当行をすべて返します。夜間同期ジョブだけ回数が2倍になっている点に気づけるかも見どころです。",
    gold: [
      { path: "src/config.ts", text: "MAX_RETRY_COUNT = 5" },
      { path: "src/services/label.ts", text: "callVendor(shipmentId), MAX_RETRY_COUNT" },
      { path: "src/services/payment.ts", text: "callGateway(orderId, amount), MAX_RETRY_COUNT" },
      { path: "src/jobs/nightly-sync.ts", text: "MAX_RETRY_COUNT * 2" },
    ],
    expect: ["label|ラベル", "payment|決済", "nightly|夜間", "10"],
  },
  {
    label: "言い換え（語彙のズレ）",
    question: "テレワークした日の交通費は会社から出ますか？",
    point:
      "資料には「テレワーク」「交通費」ではなく「在宅勤務」「通勤手当」と書かれています。文字列一致の grep が本来苦手なケースで、ベクトル検索の得意分野です。エージェントが 0 件の結果を見て、自分で言い換えて再検索できるかに注目してください。",
    gold: [
      { path: "hr/remote-work-policy.md", text: "通勤手当（定期代）は日割りで支給しない" },
    ],
    expect: ["日割り|支給しない|支給されない|支給されません|出ません"],
  },
  {
    label: "複数ホップ（参照を辿る）",
    question: "決済が止まったとき、最初に電話すべき人の内線番号は？",
    point:
      "答えは2つのファイルにまたがっています。障害対応手順に「決済基盤チームのリーダーへ連絡（連絡先一覧を参照）」とあり、内線番号は連絡先一覧にしかありません。RAG は質問文に似た断片を1回取るだけなので、2つ目のファイルに辿り着けないことが多いです。",
    gold: [
      { path: "engineering/runbooks/payment-outage.md", text: "最初に決済基盤チームのリーダーへ電話" },
      { path: "org/contacts.md", text: "佐伯 恭平 | 4127" },
    ],
    expect: ["4127"],
  },
  {
    label: "時系列の集約",
    question: "2024年に廃止された機能やサービスをすべて教えて",
    point:
      "変更履歴の複数のバージョンと、会議の議事録（FAX通知の廃止決定）に分散しています。「廃止」で grep すれば一覧できますが、ベクトル検索では断片の一部しか拾えないことがあります。",
    gold: [
      { path: "engineering/changelog.md", text: "Tracking API v1 を廃止" },
      { path: "engineering/changelog.md", text: "旧CSV一括取込機能を廃止" },
      { path: "org/meeting-notes/2024-08-20.md", text: "FAX通知は 2024年9月末をもって廃止" },
    ],
    expect: ["v1", "CSV", "FAX"],
  },
  {
    label: "ふわっとした質問",
    question: "新しく入った社員は最初の1週間で何をすればいい？",
    point:
      "どの資料に書いてあるか明らかで、言い回しも近いケース。両方とも答えられるはずです。こういう質問では RAG の方が速く安く済みます。",
    gold: [
      { path: "hr/onboarding.md", text: "## 最初の1週間" },
    ],
    expect: ["メンター", "ミルキーウェイ|操作研修"],
  },
];
