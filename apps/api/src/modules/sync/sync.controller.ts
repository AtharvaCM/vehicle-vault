import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vehicle-vault/shared';

import { CurrentUser } from '../../common/auth/decorators/current-user.decorator';
import { successResponse } from '../../common/utils/api-response.util';
import { SyncChangesQueryDto } from './dto/sync-changes-query.dto';
import { SyncService } from './sync.service';

@ApiTags('Sync')
@ApiBearerAuth()
@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Get('changes')
  @ApiOperation({ summary: 'What changed since a cursor, for a client that keeps its own copy' })
  async changes(@CurrentUser() user: AuthUser, @Query() query: SyncChangesQueryDto) {
    return successResponse(await this.syncService.changesSince(user.id, query.cursor, query.limit));
  }
}
