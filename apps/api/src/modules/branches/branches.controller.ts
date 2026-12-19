import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { BranchesService } from './branches.service.js';
import {
  BranchSettingsResponseDto,
  CreateBranchDto,
  ListBranchesQuery,
  UpdateBranchDto,
  UpdateBranchSettingsDto,
} from './dto/branch.dto.js';

@ApiTags('Branches')
@ApiBearerAuth('access-token')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @RequirePermissions('branches.view')
  @ApiOperation({
    summary: 'Branches you can access (search: name, code, city)',
  })
  list(@Query() query: ListBranchesQuery) {
    return this.branches.list(query);
  }

  @Get(':id')
  @RequirePermissions('branches.view')
  @ApiOperation({ summary: 'One branch' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.branches.get(id);
  }

  @Post()
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Create a branch' })
  @ApiConflictResponse({ description: 'BRANCH_CODE_TAKEN' })
  create(@Body() dto: CreateBranchDto) {
    return this.branches.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Update a branch (the code cannot change)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBranchDto) {
    return this.branches.update(id, dto);
  }

  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Close a branch temporarily' })
  @ApiUnprocessableEntityResponse({ description: 'LAST_ACTIVE_BRANCH' })
  deactivate(@Param('id', ParseUUIDPipe) id: string) {
    return this.branches.deactivate(id);
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Reopen an inactive branch' })
  activate(@Param('id', ParseUUIDPipe) id: string) {
    return this.branches.activate(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Delete an inactive branch (soft delete; the code stays reserved)' })
  @ApiUnprocessableEntityResponse({ description: 'BRANCH_ACTIVE' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.branches.remove(id);
  }

  @Get(':id/settings')
  @RequirePermissions('settings.view')
  @ApiOperation({ summary: 'Branch overrides of business settings' })
  getSettings(@Param('id', ParseUUIDPipe) id: string): Promise<BranchSettingsResponseDto> {
    return this.branches.getSettings(id);
  }

  @Patch(':id/settings')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Change branch overrides (null = inherit the business setting)' })
  updateSettings(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBranchSettingsDto,
  ): Promise<BranchSettingsResponseDto> {
    return this.branches.updateSettings(id, dto);
  }
}
