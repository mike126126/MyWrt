'use strict';
'require baseclass';
'require ui';

// Native ACL-filtered LuCI menu; render it inside MyWrt's own compatibility shell.
return baseclass.extend({
	__init__() {
		ui.menu.load().then(tree => this.render(tree));
	},
	render(tree) {
		const mode = document.getElementById('modemenu');
		const main = document.getElementById('topmenu');
		const children = ui.menu.getChildren(tree);
		for (const child of children) {
			const active = child.name === (L.env.requestpath[0] || children[0]?.name);
			mode.appendChild(E('li', {}, E('a', { href: L.url(child.name), class: active ? 'active' : '' }, _(child.title))));
			if (active) {
				for (const item of ui.menu.getChildren(child))
					main.appendChild(this.menuItem(item, [child.name], 0));
			}
		}
		main.style.display = '';
		if (children.length > 1) mode.style.display = '';
		let node = tree;
		const path = L.env.dispatchpath;
		for (const part of path.slice(0, 3)) node = node?.children?.[part];
		if (node) this.tabs(node, path.slice(0, 3), 3);
	},
	menuItem(node, parent, level) {
		const parts = parent.concat(node.name);
		const children = ui.menu.getChildren(node);
		const link = E('a', { href: L.url.apply(L, parts) }, _(node.title));
		if (!children.length || level >= 6) return E('li', {}, link);
		const list = E('ul', {}, [E('li', {}, link)]);
		for (const child of children) list.appendChild(this.menuItem(child, parts, level + 1));
		return E('li', {}, E('details', {}, [E('summary', {}, _(node.title)), list]));
	},
	tabs(node, parent, depth) {
		const children = ui.menu.getChildren(node);
		if (!children.length) return;
		const target = document.getElementById('tabmenu');
		const list = E('ul', { class: 'tabs' });
		for (const child of children) {
			const active = L.env.dispatchpath[depth] === child.name;
			const parts = parent.concat(child.name);
			list.appendChild(E('li', { class: active ? 'active' : '' }, E('a', { href: L.url.apply(L, parts) }, _(child.title))));
			if (active) this.tabs(child, parts, depth + 1);
		}
		target.prepend(list);
		target.style.display = '';
	}
});
