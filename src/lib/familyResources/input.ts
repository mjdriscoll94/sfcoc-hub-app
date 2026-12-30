import { familyResourceCategories, type FamilyResource } from '@/types/familyResources';

export class FamilyResourceInputError extends Error {}

export function parseFamilyResourceDetails(input: Record<string, unknown>): Omit<FamilyResource, 'id' | 'url'> {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const category = familyResourceCategories.find(option => option.id === input.category);

  if (!title || title.length > 120) throw new FamilyResourceInputError('Enter a title of 1 to 120 characters.');
  if (description.length > 500) throw new FamilyResourceInputError('Use 500 characters or fewer for the description.');
  if (!category) throw new FamilyResourceInputError('Choose a resource category.');
  return { title, description, category: category.id };
}

export function parseFamilyResourceUrl(value: unknown): string {
  const link = typeof value === 'string' ? value.trim() : '';
  if (link.length > 2048) throw new FamilyResourceInputError('Use a link of 2,048 characters or fewer.');

  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new FamilyResourceInputError('Enter a complete HTTPS link.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new FamilyResourceInputError('Enter a complete HTTPS link without sign-in details.');
  }

  return url.href;
}

export function parseFamilyResource(value: unknown): Omit<FamilyResource, 'id'> {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return { ...parseFamilyResourceDetails(input), url: parseFamilyResourceUrl(input.url) };
}
