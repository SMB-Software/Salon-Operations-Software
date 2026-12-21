import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator.js';
import { contentDisposition } from './file-content.js';
import { FILE_STORAGE, type FileStorage, LinkSigner } from './file-storage.js';

/**
 * Opens a stored file from a signed link (local and memory drivers; Supabase
 * serves its own links). The token is the only credential, so links are
 * short-lived and the response cannot run script.
 */
@ApiExcludeController()
@Controller('files')
export class FilesController {
  constructor(
    private readonly signer: LinkSigner,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  @Public()
  @Get(':token')
  async open(
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const claims = token.length <= 2048 ? this.signer.verify(token) : null;
    if (!claims) throw new NotFoundException('This link has expired');
    const body = await this.storage.get(claims.k);
    if (!body) throw new NotFoundException('File not found');
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return new StreamableFile(body, {
      type: claims.t,
      disposition: contentDisposition(
        claims.t.startsWith('image/') ? 'inline' : 'attachment',
        claims.n,
      ),
      length: body.length,
    });
  }
}
