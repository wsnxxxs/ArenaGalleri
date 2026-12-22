// The English dictionaries. i18n.js loads this module only once English is active or chosen.
import gallery from './i18n-gallery.js';
import platform from './i18n-platform.js';
import authoring from './i18n-authoring.js';
import experience from './i18n-experience.js';
import levels from './i18n-levels.js';

export default { ...gallery, ...platform, ...authoring, ...experience, ...levels };
