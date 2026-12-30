export const familyResourceCategories = [
  { id: 'devotional', label: 'Devotional Booklets', pdf: true, action: 'Download PDF' },
  { id: 'songbook', label: 'Songbooks', pdf: true, action: 'Download PDF' },
  { id: 'guide', label: 'Instructions & Guides', pdf: true, action: 'Download PDF' },
  { id: 'podcast', label: 'Podcasts', pdf: false, action: 'Listen to podcast' },
  { id: 'video', label: 'Videos', pdf: false, action: 'Watch video' },
  { id: 'link', label: 'Other Resources', pdf: false, action: 'Open resource' },
] as const;

export type FamilyResourceCategory = typeof familyResourceCategories[number]['id'];

export type FamilyResource = {
  id: string;
  title: string;
  description: string;
  category: FamilyResourceCategory;
  url: string;
};

export function groupFamilyResources(resources: FamilyResource[]) {
  return familyResourceCategories.map(category => ({
    ...category,
    resources: resources.filter(resource => resource.category === category.id),
  })).filter(category => category.resources.length > 0);
}
