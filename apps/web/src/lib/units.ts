/** How a cooked dish is counted, as shown to staff and customers. */
export const unitName = (unit?: string | null) => ({ plate: 'plates', piece: 'pieces', count: 'nos' } as Record<string, string>)[unit ?? 'plate'] ?? 'plates';
