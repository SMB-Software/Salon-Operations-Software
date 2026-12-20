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
  Put,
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
import { BranchScheduleService } from './branch-schedule.service.js';
import { BranchesService } from './branches.service.js';
import {
  type BranchClosureResponseDto,
  type BranchScheduleResponseDto,
  CreateClosureDto,
  SetBusinessHoursDto,
} from './dto/branch-schedule.dto.js';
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
  constructor(
    private readonly branches: BranchesService,
    private readonly schedule: BranchScheduleService,
  ) {}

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

  @Get(':id/schedule')
  @RequirePermissions('branches.view')
  @ApiOperation({ summary: 'Opening hours, timezone and upcoming closures of a branch' })
  getSchedule(@Param('id', ParseUUIDPipe) id: string): Promise<BranchScheduleResponseDto> {
    return this.schedule.get(id);
  }

  @Put(':id/hours')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Replace the weekly opening hours (weekdays left out are closed)' })
  setHours(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetBusinessHoursDto,
  ): Promise<BranchScheduleResponseDto> {
    return this.schedule.setHours(id, dto);
  }

  @Post(':id/closures')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Close the branch on a date (holiday, maintenance)' })
  @ApiConflictResponse({ description: 'CLOSURE_EXISTS' })
  addClosure(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateClosureDto,
  ): Promise<BranchClosureResponseDto> {
    return this.schedule.addClosure(id, dto);
  }

  @Delete(':id/closures/:closureId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Reopen the branch on a closed date' })
  removeClosure(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('closureId', ParseUUIDPipe) closureId: string,
  ): Promise<void> {
    return this.schedule.removeClosure(id, closureId);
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
