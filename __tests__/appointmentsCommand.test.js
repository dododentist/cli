/* Copyright 2025 DodoDentist LLC */

import { fail, printJson } from '@monorepool/agentfirst/output.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import appointmentsCommand from '../appointmentsCommand.js'
import { cyan } from '../formatOutput.js'
import api from '../request.js'

vi.mock('../request.js', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() },
}))
vi.mock('@monorepool/agentfirst/output.js', async importOriginal => ({
  ...(await importOriginal()),
  printJson: vi.fn(),
  fail: vi.fn(),
}))

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

const run = args =>
  appointmentsCommand().exitOverride().parseAsync(args, { from: 'user' })

const subcommandOption = (subcommand, flag) =>
  appointmentsCommand()
    .commands.find(command => command.name() === subcommand)
    .options.find(option => option.long === flag)

const failedWith = message =>
  expect(fail).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: expect.stringContaining(message) }),
    { json: true },
  )

// An appointment still to schedule (TO_SCHEDULE) is a visit the dentist
// planned that has no date yet: the API stores it without times and books it
// when an update gives it both.
describe('appointments still to schedule', () => {
  it('lists TO_SCHEDULE among the statuses a write takes', () => {
    for (const subcommand of ['add', 'update']) {
      expect(subcommandOption(subcommand, '--status').description).toContain(
        'REQUESTED, TO_SCHEDULE, SCHEDULED, PATIENT_ARRIVED, NO_SHOW or CANCELED',
      )
    }
    expect(subcommandOption('add', '--startTime').mandatory).toBe(false)
  })

  it('plans one without a date, sending its planned length and no times', async () => {
    api.post.mockResolvedValue({ _id: 'planned' })
    await run([
      'add',
      '--clinicId',
      'clinic',
      '--patientId',
      'patient',
      '--status',
      'TO_SCHEDULE',
      '--duration',
      '60',
      '--json',
    ])
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/api/appointments', {
      clinicId: 'clinic',
      patientId: 'patient',
      status: 'TO_SCHEDULE',
      duration: 60,
    })
    expect(printJson).toHaveBeenCalledExactlyOnceWith({
      ok: true,
      id: 'planned',
    })
    expect(fail).not.toHaveBeenCalled()
  })

  it('takes the status from --body too', async () => {
    api.post.mockResolvedValue({ _id: 'planned' })
    await run([
      'add',
      '--clinicId',
      'clinic',
      '--body',
      '{"status":"TO_SCHEDULE","patientId":"patient"}',
      '--json',
    ])
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/api/appointments', {
      clinicId: 'clinic',
      patientId: 'patient',
      status: 'TO_SCHEDULE',
    })
  })

  it('still needs a start for any other appointment', async () => {
    await run([
      'add',
      '--clinicId',
      'clinic',
      '--patientId',
      'patient',
      '--json',
    ])
    await run(['add', '--status', 'SCHEDULED', '--json'])
    expect(api.post).not.toHaveBeenCalled()
    expect(fail).toHaveBeenCalledTimes(2)
    expect(fail.mock.calls.map(([error]) => error.message)).toEqual([
      '--startTime is required unless --status TO_SCHEDULE',
      '--startTime is required unless --status TO_SCHEDULE',
    ])
  })

  it('books a dated appointment as before', async () => {
    api.post.mockResolvedValue({ _id: 'booked' })
    await run([
      'add',
      '--clinicId',
      'clinic',
      '--startTime',
      '2026-09-01T09:00:00.000Z',
      '--endTime',
      '2026-09-01T09:30:00.000Z',
      '--json',
    ])
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/api/appointments', {
      clinicId: 'clinic',
      startTime: '2026-09-01T09:00:00.000Z',
      endTime: '2026-09-01T09:30:00.000Z',
    })
  })

  it.each([
    [['--startTime', '2026-09-01T09:00:00.000Z']],
    [['--endTime', '2026-09-01T09:30:00.000Z']],
    [['--body', '{"startTime":"2026-09-01T09:00:00.000Z"}']],
  ])(
    'refuses times on one to schedule rather than dropping them: %j',
    async times => {
      await run(['add', '--status', 'TO_SCHEDULE', ...times, '--json'])
      expect(api.post).not.toHaveBeenCalled()
      failedWith('An appointment to schedule has no date yet')
    },
  )

  it.each(['abc', '1.5', '-30', ''])(
    'refuses a duration that is not whole minutes: %j',
    async duration => {
      await run([
        'add',
        '--status',
        'TO_SCHEDULE',
        '--duration',
        duration,
        '--json',
      ])
      expect(api.post).not.toHaveBeenCalled()
      failedWith('--duration must be a whole number of minutes')
    },
  )

  it('books one still to schedule by giving it both times', async () => {
    api.put.mockResolvedValue({ _id: 'planned' })
    await run([
      'update',
      'planned',
      '--clinicId',
      'clinic',
      '--status',
      'SCHEDULED',
      '--startTime',
      '2026-09-03T09:00:00.000Z',
      '--endTime',
      '2026-09-03T10:00:00.000Z',
      '--json',
    ])
    expect(api.put).toHaveBeenCalledExactlyOnceWith(
      '/api/appointments/planned',
      {
        _id: 'planned',
        clinicId: 'clinic',
        status: 'SCHEDULED',
        startTime: '2026-09-03T09:00:00.000Z',
        endTime: '2026-09-03T10:00:00.000Z',
      },
    )
  })

  it('changes the planned length of one to schedule', async () => {
    api.put.mockResolvedValue({ _id: 'planned' })
    await run([
      'update',
      'planned',
      '--clinicId',
      'clinic',
      '--duration',
      '45',
      '--json',
    ])
    expect(api.put).toHaveBeenCalledExactlyOnceWith(
      '/api/appointments/planned',
      {
        _id: 'planned',
        clinicId: 'clinic',
        duration: 45,
      },
    )
  })

  it('refuses an update to TO_SCHEDULE that also sends a time, before reading anything', async () => {
    await run([
      'update',
      'booked',
      '--status',
      'TO_SCHEDULE',
      '--startTime',
      '2026-09-03T09:00:00.000Z',
      '--json',
    ])
    expect(api.get).not.toHaveBeenCalled()
    expect(api.put).not.toHaveBeenCalled()
    failedWith('An appointment to schedule has no date yet')
  })

  it('lists an appointment without a date as such, with its planned length', async () => {
    api.get.mockResolvedValue([
      {
        _id: 'booked',
        startTime: '2026-09-01T09:00:00.000Z',
        status: 'SCHEDULED',
        patientId: 'patient',
      },
      {
        _id: 'planned',
        status: 'TO_SCHEDULE',
        duration: 60,
        patientId: 'patient',
      },
      { _id: 'dropped', status: 'CANCELED' },
    ])
    await run(['list', '--patientId', 'patient'])
    expect(api.get).toHaveBeenCalledExactlyOnceWith(
      '/api/appointments?patientId=patient',
    )
    expect(console.log.mock.calls).toEqual([
      ['Found 3 appointment(s):'],
      ['1. 2026-09-01T09:00:00.000Z · SCHEDULED · patient patient (booked)'],
      ['2. no date · TO_SCHEDULE · 60 min · patient patient (planned)'],
      ['3. no date · CANCELED (dropped)'],
    ])
    expect(printJson).not.toHaveBeenCalled()
  })

  it('does not call a start the projection left out missing', async () => {
    api.get.mockResolvedValue([{ _id: 'booked', status: 'SCHEDULED' }])
    await run(['list', '--fields', 'status'])
    expect(console.log.mock.calls).toEqual([
      ['Found 1 appointment(s):'],
      ['1. SCHEDULED (booked)'],
    ])
  })

  it('reads the planned length of one to schedule', async () => {
    api.get.mockResolvedValue({
      _id: 'planned',
      status: 'TO_SCHEDULE',
      duration: 60,
      patientId: 'patient',
    })
    await run(['read', 'planned'])
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/api/appointments/planned')
    expect(console.log).toHaveBeenCalledWith(`${cyan('status')}  TO_SCHEDULE`)
    expect(console.log).toHaveBeenCalledWith(`${cyan('duration')}  60 min`)
    expect(console.log).not.toHaveBeenCalledWith(
      expect.stringContaining(cyan('start')),
    )
  })
})
