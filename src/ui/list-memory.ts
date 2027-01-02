/** Cómo se dejó cada lista del módulo abierto. Solo se llena en el navegador. */
const lists = new Map<string, string>();

export const rememberList = (path: string, href: string) => void lists.set(path, href);

export const forgetLists = () => lists.clear();

/** Enlace a la lista como se dejó; desde la lista misma, `href` la limpia. */
export const recallList = (href: string, pathname?: string) =>
  href === pathname ? href : (lists.get(href) ?? href);
