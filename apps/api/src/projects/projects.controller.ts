import { Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { createCreationSchema, listCreationsQuerySchema, type CreateCreation, type ListCreationsQuery } from "../creations/creations.schemas";
import { CreationsService } from "../creations/creations.service";
import { ZodPipe } from "../shared/zod.pipe";
import { createProjectSchema, updateProjectSchema, type CreateProject, type UpdateProject } from "./projects.schemas";
import { ProjectsService } from "./projects.service";
import { CharterService } from "./charter.service";
import { charterSourceSchema, type CharterSource } from "@studio/shared";
import { z } from "zod";

const settleSchema = z.object({ accept: z.boolean() });

@Controller("projects")
export class ProjectsController {
  constructor(
    @Inject(ProjectsService) private readonly projects: ProjectsService,
    @Inject(CreationsService) private readonly creations: CreationsService,
    @Inject(CharterService) private readonly charter: CharterService,
  ) {}

  @Get()
  list() {
    return this.projects.list();
  }

  @Post()
  create(@Body(new ZodPipe(createProjectSchema)) body: CreateProject) {
    return this.projects.create(body);
  }

  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string) {
    return this.projects.get(id);
  }

  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateProjectSchema)) body: UpdateProject) {
    return this.projects.update(id, body);
  }

  @Delete(":id")
  remove(@Param("id", ParseUUIDPipe) id: string) {
    return this.projects.remove(id);
  }

  /** Lance l'import d'une charte (un fichier du client, une page web ou du texte) : Claude en tire couleurs, polices et règles. */
  @Post(":id/charter/import")
  startImport(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(charterSourceSchema)) body: CharterSource) {
    return this.charter.startImport(id, body);
  }

  @Get(":id/charter/import/:taskId")
  importResult(@Param("id", ParseUUIDPipe) id: string, @Param("taskId", ParseUUIDPipe) taskId: string) {
    return this.charter.importResult(id, taskId);
  }

  /** Retient (`accept: true`) ou écarte une règle que Claude a repérée dans un retour. */
  @Post(":id/charter/suggestions/:suggestionId")
  settle(@Param("id", ParseUUIDPipe) id: string, @Param("suggestionId") suggestionId: string, @Body(new ZodPipe(settleSchema)) body: { accept: boolean }) {
    return this.charter.settle(id, suggestionId, body.accept);
  }

  @Get(":id/creations")
  async listCreations(@Param("id", ParseUUIDPipe) id: string, @Query(new ZodPipe(listCreationsQuerySchema)) query: ListCreationsQuery) {
    await this.projects.get(id);
    return this.creations.list({ ...query, projectId: id });
  }

  @Post(":id/creations")
  createCreation(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(createCreationSchema)) body: CreateCreation) {
    return this.creations.create(id, body);
  }
}
