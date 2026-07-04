// Plain-Japanese guidance for every Responses API parameter the settings
// panel exposes, fixes, or intentionally excludes. Salvaged and updated from
// the former settings-inventory catalog.

export type EditableSettingHelp = {
  what: string;
  effect: string;
  whenToUse: string;
  recommendation: string;
  risk: string;
};

export const SETTING_HELP = {
  developerInstructions: {
    what: "アプリ側・開発者側がモデルに必ず守らせたい上位指示です。Responses APIのinstructionsに入ります。",
    effect: "すべての回答に、この基本方針が適用されます。",
    whenToUse: "チャット全体でAIに一貫して守らせたい方針があるときに使います。",
    recommendation:
      "必要な場合だけ入力してください。通常の質問はチャット下部から送ります。",
    risk: "長すぎる指示は毎回トークンを消費し、応答の柔軟性を下げることがあります。",
  },
  customUserInstructions: {
    what: "回答の好み・口調・前提条件などを追加する任意指示です。開発者指示と区切ってinstructionsへ合成されます。",
    effect: "回答の口調や長さなどの傾向が変わります。",
    whenToUse: "毎回同じ好みを指定したいときに使います。",
    recommendation:
      "一時的な依頼は通常メッセージで送り、継続したい好みだけを書いてください。",
    risk: "開発者指示と矛盾する内容は無視されたり不安定になったりします。",
  },
  temperature: {
    what: "回答候補の選び方の広がり（ランダム性）です。0〜2。",
    effect: "低いほど毎回安定した回答になり、高いほど多様で意外な回答になります。",
    whenToUse: "回答がぶれすぎる、または創作的に広げたいときだけ指定します。",
    recommendation:
      "通常は未指定（APIデフォルト=1）。安定寄り0.2〜0.5、創作寄り1.0前後。top_pと同時に変えないでください。",
    risk: "高すぎると事実性が下がり、0でも完全に同一の回答は保証されません。",
  },
  topP: {
    what: "候補に含める単語を確率上位からどこまでにするか（nucleus sampling）。0〜1。",
    effect: "小さくすると有力な候補に絞られ、大きくすると幅広い候補から選びます。",
    whenToUse: "temperatureより細かく候補の裾を制御したいときに使います。",
    recommendation:
      "通常は未指定。調整するならtemperatureとどちらか一方だけにしてください。",
    risk: "極端に小さい値は回答の多様性を失わせ、繰り返しを増やすことがあります。",
  },
  maxOutputTokens: {
    what: "1回の応答で生成できるトークン数の上限です。",
    effect: "小さくすると回答が途中で切れやすくなり、大きくすると長い回答を許可します。",
    whenToUse: "コスト管理や、回答が長すぎる/短く切れるときに指定します。",
    recommendation:
      "通常は未指定。目安は短め512、標準1024、長め2048。上限はスナップショットにより異なります（0513は4,096、0806/1120は16,384）。",
    risk: "品質を上げる設定ではありません。上限に達すると回答は途中で終わります。",
  },
  truncation: {
    what: "会話がモデルのコンテキスト上限を超えたときの自動切り詰め方針です。",
    effect:
      "autoにすると古いターンから自動で削って続行します。disabled（デフォルト）では上限超過時にエラーになります。",
    whenToUse: "長い会話でエラーになるより、古い文脈を捨てても続けたいときにautoにします。",
    recommendation: "通常は未指定（disabled）。長時間の会話が多いならautoも有効です。",
    risk: "autoでは古いメッセージが黙って文脈から消えるため、前提を忘れたような回答になることがあります。",
  },
  textFormat: {
    what: "応答の出力形式です。text（通常）/ json_object（JSONモード）/ json_schema（Structured Outputs）。",
    effect:
      "json_objectは有効なJSONのみを返します。json_schemaは指定したJSONスキーマに厳密に従います。",
    whenToUse: "回答をプログラムで処理したいときにJSON系を使います。",
    recommendation:
      "通常はtext。構造化が必要ならjson_schema（strict推奨）を使ってください。json_objectは旧方式です。",
    risk: "JSON系ではMarkdownの読みやすい回答は返りません。json_schemaは4o-0513では使えません。またJSON指定時はプロンプトにJSONという語を含める必要がある場合があります。",
  },
  serviceTier: {
    what: "リクエストの処理階層です。auto / default / priority。",
    effect: "priorityは追加料金で低レイテンシ処理になります（契約が必要）。",
    whenToUse: "応答速度を契約に応じて制御したいときに使います。",
    recommendation: "通常は未指定（auto相当）。priorityは課金と契約条件を確認してから。",
    risk: "priorityは追加コストがかかります。flex/scaleはgpt-4o向けでないため選択肢から除外しています。",
  },
  promptCacheKey: {
    what: "プロンプトキャッシュのルーティングに使う任意キーです。",
    effect: "同じキーの類似リクエストがキャッシュにヒットしやすくなり、コストとレイテンシが下がることがあります。",
    whenToUse: "同じ長い指示を繰り返し送る使い方で最適化したいときに使います。",
    recommendation: "通常は未指定で問題ありません。設定するなら用途単位の固定文字列を。",
    risk: "個人情報や秘密情報をキーに入れないでください。",
  },
  promptCacheRetention: {
    what: "プロンプトキャッシュの保持方針です。in_memory（既定・数分〜1時間）/ 24h。",
    effect: "24hにするとキャッシュが最大24時間保持され、間隔の空いた再利用でもヒットしやすくなります。",
    whenToUse: "同じ長い指示を1日を通して繰り返し使うときに24hを検討します。",
    recommendation: "通常は未指定。",
    risk: "モデルやアカウント条件によっては利用できない場合があります。",
  },
  safetyIdentifier: {
    what: "エンドユーザーを識別するための匿名IDです。OpenAI側のポリシー違反検知に使われます。",
    effect: "違反が検知された場合に、アカウント全体でなくユーザー単位の対処が可能になります。",
    whenToUse: "複数ユーザーにサービスを提供する場合に推奨されます。",
    recommendation: "メールアドレス等ではなく、ハッシュ化した値を使ってください。",
    risk: "個人を直接特定できる値（氏名・メール等）を送らないでください。",
  },
  metadata: {
    what: "リクエストに付与できる最大16組のキーと値（キー64文字・値512文字まで）です。",
    effect:
      "本来はOpenAI側に保存されたレスポンスの検索用です。本アプリはstore:falseのため、実質的にリクエストログの目印にしかなりません。",
    whenToUse: "APIリクエストに目印を付けたい場合のみ使います。",
    recommendation: "通常は未指定で問題ありません。",
    risk: "store:falseでは後から参照できないため、効果はほぼありません。秘密情報は入れないでください。",
  },
} satisfies Record<string, EditableSettingHelp>;

export type FixedSettingRow = {
  name: string;
  value: string;
  reason: string;
};

// Parameters the app pins to a fixed value. Shown as disabled controls with
// the reason, never hidden (AGENTS.md UI exposure policy).
export const FIXED_SETTINGS: FixedSettingRow[] = [
  {
    name: "store / OpenAI側保存",
    value: "false 固定",
    reason:
      "会話はSupabaseデータベースだけに保存する設計のため、OpenAI側には残しません。",
  },
  {
    name: "stream / ストリーミング",
    value: "true 固定",
    reason: "チャットは常にストリーミング表示で動作します。",
  },
  {
    name: "tools / ツール",
    value: "[]（なし）固定",
    reason:
      "Web検索・ファイル検索・関数実行などのツール実行は、権限と安全設計が必要なため今回の再構築では対象外です。",
  },
  {
    name: "tool_choice / ツール選択",
    value: "none 固定",
    reason: "toolsが空のため、ツール選択も「使わない」に固定しています。",
  },
  {
    name: "parallel_tool_calls / 並列ツール呼び出し",
    value: "未送信",
    reason: "ツール自体を使わないため意味を持ちません。",
  },
];

export type ExcludedSettingRow = {
  name: string;
  reason: string;
};

// Parameters that exist on the Responses API but are intentionally not
// exposed, each with the exact reason (omission review requirement).
export const EXCLUDED_SETTINGS: ExcludedSettingRow[] = [
  {
    name: "top_logprobs",
    reason:
      "対数確率を保存する列も表示するUIもまだ無く、値を受け取っても捨てることになるため保留しています。",
  },
  {
    name: "background",
    reason: "バックグラウンド実行はstore:trueが必須のため、本アプリの保存方針と両立しません。",
  },
  {
    name: "previous_response_id / conversation",
    reason:
      "OpenAI側の会話状態に依存する機能で、store:trueが前提です。本アプリはDB履歴から毎回入力を構築します。",
  },
  {
    name: "reasoning.* / text.verbosity",
    reason: "o系・GPT-5系モデル専用のパラメータで、gpt-4oでは拒否されます。",
  },
  {
    name: "prompt（プロンプトテンプレート）",
    reason:
      "OpenAIダッシュボードで管理するPromptオブジェクトが前提で、アプリ内の指示設定と競合するため保留しています。",
  },
  {
    name: "include / stream_options",
    reason: "レスポンスに含める内部項目の指定で、ユーザー設定としての意味がありません。",
  },
  {
    name: "user",
    reason: "非推奨となり、safety_identifierとprompt_cache_keyに置き換えられました。",
  },
  {
    name: "moderation / context_management",
    reason: "gpt-4oでの動作と安全な既定値が未確認のため、確認が取れるまで保留しています。",
  },
  {
    name: "frequency_penalty / presence_penalty / logit_bias / seed",
    reason:
      "Chat Completions API専用のパラメータで、Responses APIには存在しません。",
  },
];
