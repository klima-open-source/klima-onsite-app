import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeError } from '~/core/errors'
import { PeopleService } from '~/features/people/services/people'
import { ClaimableRole } from '~/features/people/types'

// Every call of the page, as the server receives it. `$fetch` is a stand-in.

const request = vi.fn()
const ID = '3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'

beforeEach(() => {
  request.mockReset().mockResolvedValue(null)
  vi.stubGlobal('$fetch', { create: () => request })
})

describe('PeopleService', () => {
  it('reads the people a page at a time', async () => {
    await new PeopleService().listPeople(2)
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/people', { query: { page: 2 } })
  })

  it('registers a person with her project, cédula, name, company and role', async () => {
    const person = {
      projectId: PROJECT,
      cedula: '1234567',
      name: 'Juan Pérez',
      company: 'Klima',
      role: ClaimableRole.STOREKEEPER,
    }
    await new PeopleService().register(person)
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/people', { method: 'POST', body: person })
  })

  it('restores access, retires, reinstates and moves by the id the list gave', async () => {
    const service = new PeopleService()
    await service.resetAccess(ID)
    await service.retire(ID)
    await service.reinstate(ID)
    await service.move(ID, PROJECT)
    expect(request.mock.calls).toEqual([
      [`/api/people/${ID}/reset-access`, { method: 'POST', body: {} }],
      [`/api/people/${ID}/retire`, { method: 'POST', body: {} }],
      [`/api/people/${ID}/reinstate`, { method: 'POST', body: {} }],
      [`/api/people/${ID}/move`, { method: 'POST', body: { projectId: PROJECT } }],
    ])
  })

  it('joins a person to an email account by the id the list gave', async () => {
    await new PeopleService().linkAccount(ID, 'persona@prueba.test')
    expect(request).toHaveBeenCalledExactlyOnceWith(`/api/people/${ID}/link-account`, {
      method: 'POST',
      body: { email: 'persona@prueba.test' },
    })
  })

  it('takes an email account away, with the reason only when there is one', async () => {
    const service = new PeopleService()
    await service.unlinkAccount(ID, 'persona@prueba.test', 'Correo equivocado')
    await service.unlinkAccount(ID, 'persona@prueba.test')
    expect(request.mock.calls).toEqual([
      [`/api/people/${ID}/unlink-account`, { method: 'POST', body: { email: 'persona@prueba.test', reason: 'Correo equivocado' } }],
      [`/api/people/${ID}/unlink-account`, { method: 'POST', body: { email: 'persona@prueba.test' } }],
    ])
  })

  it('reads the list narrowed by what was asked, leaving out what was not', async () => {
    await new PeopleService().listPeople(2, { q: 'gómez', status: 'registrada' as never, projectId: PROJECT })
    await new PeopleService().listPeople(1, {})
    expect(request.mock.calls).toEqual([
      ['/api/people', { query: { page: 2, q: 'gómez', status: 'registrada', projectId: PROJECT } }],
      ['/api/people', { query: { page: 1 } }],
    ])
  })

  it('erases, changes a role and reads the keys of the day by the routes that do it', async () => {
    const service = new PeopleService()
    await service.erase(ID)
    await service.changeRole(ID, 'sst')
    await service.loadKeyQuota()
    expect(request.mock.calls).toEqual([
      [`/api/people/${ID}/erase`, { method: 'POST', body: {} }],
      [`/api/people/${ID}/change-role`, { method: 'POST', body: { role: 'sst' } }],
      ['/api/people/key-quota'],
    ])
  })

  it('imports the office’s rows in one call, as they are', async () => {
    const rows = [
      { cedula: '1000000001', name: 'Persona Prueba', company: 'Empresa Falsa', role: ClaimableRole.RESIDENT },
    ]
    await new PeopleService().importPeople(rows)
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/people/import', { method: 'POST', body: { rows } })
  })

  it('reads and writes the office’s switch', async () => {
    const service = new PeopleService()
    await service.loadAccessSwitch()
    await service.saveAccessSwitch(true)
    expect(request.mock.calls).toEqual([
      ['/api/people/access-switch'],
      ['/api/people/access-switch', { method: 'PUT', body: { enabled: true } }],
    ])
  })

  it('lets a refusal through, and it reads as a typed error with the server’s words', async () => {
    const refusal = new FetchError('409')
    refusal.response = { status: 409 } as Response
    refusal.data = { status: 'CONFLICT', message: 'Esa cédula ya está registrada.' }
    request.mockRejectedValue(refusal)

    const caught = await new PeopleService()
      .register({ projectId: PROJECT, cedula: '1', name: 'x', company: 'y', role: ClaimableRole.STOREKEEPER })
      .catch(normalizeError)

    expect(caught).toMatchObject({ code: 'CONFLICT', message: 'Esa cédula ya está registrada.' })
  })
})
