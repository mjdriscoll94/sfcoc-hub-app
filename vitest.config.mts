import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: [
      'src/lib/mcp/**/*.test.ts',
      'src/lib/lifeGroups/**/*.test.ts',
      'src/lib/leadership/**/*.test.ts',
      'src/lib/familyResources/**/*.test.ts',
      'src/lib/prayer/**/*.test.ts',
      'src/lib/dashboard/**/*.test.ts',
      'src/lib/calendar/**/*.test.ts',
      'src/lib/auth/**/*.test.ts',
      'src/lib/email/**/*.test.ts',
      'src/lib/utils/householdMembers.test.ts',
      'src/lib/utils/emailListImport.test.ts',
      'src/lib/utils/announcementText.test.ts',
      'src/lib/utils/__tests__/contrast.test.ts',
      'src/types/**/*.test.ts',
    ],
  },
});
