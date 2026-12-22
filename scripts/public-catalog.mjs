// Only fields used by the public gallery belong in its display catalog.
const pick = (value, fields) => Object.fromEntries(fields.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));

export function publicCatalog(data, buildInfo) {
  const listed = new Set(data.models.map(model => model.id));
  return {
    ...pick(data, ['title', 'subtitle', 'description', 'repo', 'schemaVersion']),
    buildInfo: pick(buildInfo, ['datapack', 'catalogDigest', 'schemaVersion']),
    models: data.models.map(model => {
      const item = pick(model, ['id', 'name', 'vendor', 'logo', 'brandUrl', 'brandName', 'vendorNote', 'aliases']);
      // A retired ID may compact to another model's display name. Keep it separate from aliases.
      const legacyIds = (data.modelPool ?? []).filter(m => m.replacedBy === model.id && !listed.has(m.id)).map(m => m.id);
      if (legacyIds.length) item.legacyIds = legacyIds;
      return item;
    }),
    harnesses: (data.harnesses ?? []).map(item => pick(item, ['id', 'name', 'kind', 'maker', 'url', 'logo', 'aliases', 'listed'])),
    providers: (data.providers ?? []).map(item => pick(item, ['id', 'name', 'kind', 'operator', 'url', 'logo', 'aliases', 'listed'])),
    tasks: data.tasks.map(task => ({
      ...pick(task, ['id', 'title', 'summary', 'date', 'category', 'domains', 'sandtable', 'sceneProfile', 'prompt', 'promptPending', 'version', 'owner', 'referenceCredit']),
      references: (task.references ?? []).map(ref => pick(ref, ['name', 'src', 'thumb', 'caption', 'width', 'height'])),
      promptVariants: (task.promptVariants ?? []).map(variant => pick(variant, ['id', 'label', 'prompt'])),
      conditions: (task.conditions ?? []).map(condition => pick(condition, ['id', 'label', 'note', 'mobile'])),
      results: task.results.map(result => ({
        ...pick(result, ['id', 'model', 'effort', 'harness', 'harnessVersion', 'provider', 'sourceLabel', 'promptVariant',
          'title', 'summary', 'scene', 'previewModel', 'previewPoster', 'previewLoader', 'previewMode', 'addedAt',
          'captureNote', 'generationMode', 'humanIntervention']),
        guide: {
          ...pick(result.guide ?? {}, ['tips']),
          sections: (result.guide?.sections ?? []).map(section => pick(section, ['title', 'items'])),
          presets: (result.guide?.presets ?? []).map(preset => pick(preset, ['label', 'query'])),
        },
        // Only the task's own conditions; any other key in the package stays private.
        captures: pick(result.captures ?? {}, (task.conditions ?? []).map(condition => condition.id)),
        gallery: (result.gallery ?? []).map(shot => pick(shot, ['src', 'caption'])),
      })),
    })),
  };
}

// The Nginx policy also blocks these names on older deployments. Exclude them
// from the static artifact itself, including nested files from local packages.
export function publishablePackageFile(path) {
  const normalized = path.replaceAll('\\', '/').toLowerCase();
  const parts = normalized.split('/');
  const name = parts.at(-1);
  return !['data.json', 'assets/brands/readme.md'].includes(normalized)
    && !parts.some(part => part === '.git' || part === '.env' || part.startsWith('.env.'))
    && !['.datapack-source.json', 'datapack.json', 'integration.json', 'build-info.json', 'posters.json', '.ds_store'].includes(name)
    && !name.endsWith('.map');
}
