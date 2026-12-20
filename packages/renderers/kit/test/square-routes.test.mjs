import {test} from 'node:test'
import assert from 'node:assert/strict'
import {followEndpoints, morphRoute, pathSpline, routesMorph, smoothRoute, splinePath, squareRoute} from '../dist/index.js'

const down = {x: 0, y: 1}
const course = (...points) =>
  smoothRoute(
    points.map(([x, y]) => ({x, y})),
    down,
  )
/** Every frame a move draws between, as a share of the way. */
const mixes = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9]

test('a square route morphs corner by corner: every frame is a square course, never a blend that cuts a corner', () => {
  // Straight down, then jogging right on the way down: blended point by point, the jog's run slants mid-move.
  const straight = course([0, 0], [0, 300])
  const jogged = course([0, 0], [0, 150], [120, 150], [120, 300])
  assert.ok(squareRoute(straight) && squareRoute(jogged))
  assert.ok(routesMorph(straight, jogged))
  for (const mix of mixes) {
    const frame = morphRoute(straight, jogged, mix)
    assert.ok(squareRoute(frame), `the frame ${mix} of the way is square: ${splinePath(frame)}`)
  }
})

test('a square route carried with its cards stays square and on both of them', () => {
  const route = course([0, 0], [0, 100], [200, 100], [200, 300])
  for (const [source, target] of [
    [
      {x: 40, y: 10},
      {x: -60, y: 30},
    ],
    [
      {x: 0, y: 0},
      {x: 150, y: 0},
    ],
  ]) {
    const carried = followEndpoints(route, source, target)
    assert.ok(squareRoute(carried), splinePath(carried))
    assert.deepEqual(carried[0], {x: source.x, y: source.y})
    const end = carried.at(-1)
    assert.ok(Math.hypot(end.x - (200 + target.x), end.y - (300 + target.y)) < 1e-6)
  }
  // One straight run whose ends move apart across it jogs halfway, square.
  const run = course([0, 0], [0, 300])
  const apart = followEndpoints(run, {x: 0, y: 0}, {x: 80, y: 0})
  assert.ok(squareRoute(apart), splinePath(apart))
})

test('two square routes no corner-by-corner morph carries are redrawn, never blended', () => {
  // One leaves its card downward, the other across: their runs don't line up.
  const downward = course([0, 0], [0, 100], [100, 100], [100, 200])
  const across = smoothRoute(
    [
      {x: 0, y: 0},
      {x: 50, y: 0},
      {x: 50, y: 200},
      {x: 100, y: 200},
    ],
    {x: 1, y: 0},
  )
  assert.ok(squareRoute(downward) && squareRoute(across))
  assert.equal(routesMorph(downward, across), false)
  assert.equal(morphRoute(downward, across, 0.3), downward)
  assert.equal(morphRoute(downward, across, 0.7), across)
})

test('path data as splinePath writes it reads back as its chain', () => {
  const route = course([0, 0], [0, 100], [80, 100], [80, 260])
  const read = pathSpline(splinePath(route))
  assert.equal(read.length, route.length)
  for (const [index, point] of route.entries()) assert.ok(Math.hypot(point.x - read[index].x, point.y - read[index].y) < 0.01)
  assert.deepEqual(pathSpline('M0,0 L0,30'), [
    {x: 0, y: 0},
    {x: 0, y: 10},
    {x: 0, y: 20},
    {x: 0, y: 30},
  ])
  assert.equal(pathSpline('M0,0 A5,5 0 0 1 10,10'), undefined)
})
