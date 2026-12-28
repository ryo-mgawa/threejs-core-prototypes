// ビルドが埋め込む素材。音とフォントは data URL、CSS は文字列になる
declare module "*.wav" {
  const url: string;
  export default url;
}
declare module "*.woff2" {
  const url: string;
  export default url;
}
declare module "*.css" {
  const text: string;
  export default text;
}
