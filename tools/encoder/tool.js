// Placeholder. Replaced when the tool is built.
import { h } from '../../assets/js/ui.js';

export default {
  mount(root, ctx) {
    root.append(h('div', { class: 'panel' }, h('p', { class: 'note' }, ctx.t('comingSoon'))));
  },
};
