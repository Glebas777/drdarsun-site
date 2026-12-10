const DEFAULT_CLOUDFLARE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

module.exports = function getCloudflareModelCandidates(configuredModel) {
    const preferredModel = typeof configuredModel === 'string' ? configuredModel.trim() : '';
    return [...new Set([preferredModel || DEFAULT_CLOUDFLARE_MODEL, DEFAULT_CLOUDFLARE_MODEL])];
};
