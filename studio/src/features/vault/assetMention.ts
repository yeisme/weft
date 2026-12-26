/** A reference the Agent's box and Markdown texts show by name. */
export const assetMention = (asset: { id: string; title: string }) => `@[${(asset.title || asset.id).replace(/[\r\n[\]]+/g, ' ').trim()}](weft://asset/${asset.id})`
