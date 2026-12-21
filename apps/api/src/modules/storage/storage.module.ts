import { Global, Logger, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service.js';
import {
  FILE_STORAGE,
  type FileStorage,
  LinkSigner,
  linkSigningKey,
  LocalFileStorage,
  MemoryFileStorage,
  SupabaseFileStorage,
} from './file-storage.js';
import { FilesController } from './files.controller.js';

/**
 * File storage behind a port (ADR-021): STORAGE_DRIVER = local | supabase |
 * memory. Business modules inject FILE_STORAGE and never know which one runs.
 */
@Global()
@Module({
  controllers: [FilesController],
  providers: [
    {
      provide: LinkSigner,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) =>
        new LinkSigner(
          linkSigningKey(config.get('STORAGE_SIGNING_SECRET'), config.get('JWT_ACCESS_SECRET')),
        ),
    },
    {
      provide: FILE_STORAGE,
      inject: [AppConfigService, LinkSigner],
      useFactory: (config: AppConfigService, signer: LinkSigner): FileStorage => {
        const apiUrl = config.get('API_PUBLIC_URL');
        switch (config.get('STORAGE_DRIVER')) {
          case 'supabase':
            return new SupabaseFileStorage(
              config.get('SUPABASE_URL')!,
              config.get('SUPABASE_SERVICE_ROLE_KEY')!,
              config.get('SUPABASE_STORAGE_BUCKET'),
            );
          case 'memory':
            return new MemoryFileStorage(signer, apiUrl);
          default:
            if (config.isProduction) {
              new Logger('Storage').warn(
                'STORAGE_DRIVER=local in production: keep STORAGE_LOCAL_DIR on a backed-up volume',
              );
            }
            return new LocalFileStorage(config.get('STORAGE_LOCAL_DIR'), signer, apiUrl);
        }
      },
    },
  ],
  exports: [FILE_STORAGE, LinkSigner],
})
export class StorageModule {}
