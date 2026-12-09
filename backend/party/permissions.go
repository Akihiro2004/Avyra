package party

import "github.com/Akihiro2004/Avyra/backend/clock"

// Permissions are what a guest may do to the music. The host may always do
// everything. A party has one set for every guest, and the host can give any
// guest their own set instead.
//
// Five switches, not one per wire action: they are what a person setting up a
// party thinks in ("can they skip?", "can they add songs?"), and every action
// maps onto exactly one of them (see Required).
type Permissions struct {
	Playback bool `json:"playback"` // play, pause, seek
	Skip     bool `json:"skip"`     // next, previous, jump to a queued song
	Queue    bool `json:"queue"`    // add songs to the queue
	Manage   bool `json:"manage"`   // reorder, remove, clear the queue
	PlayNow  bool `json:"playNow"`  // play a song, album or playlist right now
}

// Capability names, as the error and Required report them.
const (
	CanPlayback = "playback"
	CanSkip     = "skip"
	CanQueue    = "queue"
	CanManage   = "manage"
	CanPlayNow  = "playNow"
	// HostOnly marks a party setting: no guest permission grants it.
	HostOnly = "host"
)

var (
	AllPermissions = Permissions{Playback: true, Skip: true, Queue: true, Manage: true, PlayNow: true}
	NoPermissions  = Permissions{}
)

func (p Permissions) Allows(capability string) bool {
	switch capability {
	case "":
		return true
	case CanPlayback:
		return p.Playback
	case CanSkip:
		return p.Skip
	case CanQueue:
		return p.Queue
	case CanManage:
		return p.Manage
	case CanPlayNow:
		return p.PlayNow
	}
	return false
}

// PermissionsFromWire reads {"playback": true, ...}; a missing key is false.
func PermissionsFromWire(raw interface{}) (Permissions, bool) {
	m, ok := raw.(map[string]interface{})
	if !ok {
		return Permissions{}, false
	}
	flag := func(key string) bool { v, _ := m[key].(bool); return v }
	return Permissions{
		Playback: flag("playback"),
		Skip:     flag("skip"),
		Queue:    flag("queue"),
		Manage:   flag("manage"),
		PlayNow:  flag("playNow"),
	}, true
}

// PermissionsOf is what this member may do right now.
func (p *Party) PermissionsOf(member *Member) Permissions {
	if member.IsHost {
		return AllPermissions
	}
	if member.Permissions != nil {
		return *member.Permissions
	}
	return p.GuestPermissions
}

// HostOnlyControl is the old single switch, kept on the wire for clients that
// predate permissions: on when no guest can control anything.
func (p *Party) HostOnlyControl() bool {
	if p.GuestPermissions != NoPermissions {
		return false
	}
	for _, m := range p.Members {
		if !m.IsHost && m.Permissions != nil && *m.Permissions != NoPermissions {
			return false
		}
	}
	return true
}

func (p *Party) requireHost(member *Member, message string) error {
	if !member.IsHost {
		return NewPartyError(403, "host_only", message)
	}
	return nil
}

func (p *Party) SetGuestPermissions(member *Member, perms Permissions) error {
	if err := p.requireHost(member, "Only the host can change what guests can do."); err != nil {
		return err
	}
	p.GuestPermissions = perms
	p.Touch()
	return nil
}

// SetMemberPermissions gives one guest their own set, or with nil puts them
// back on the party's.
func (p *Party) SetMemberPermissions(member *Member, targetID string, perms *Permissions) error {
	if err := p.requireHost(member, "Only the host can change what guests can do."); err != nil {
		return err
	}
	target, ok := p.Members[targetID]
	if !ok {
		return NewPartyError(404, "not_found", "That listener is no longer in this party.")
	}
	if target.IsHost {
		return NewPartyError(422, "invalid_member", "The host can always do everything.")
	}
	if perms == nil {
		target.Permissions = nil
	} else {
		copied := *perms
		target.Permissions = &copied
	}
	p.Touch()
	return nil
}

// TransferHost hands the party to another member. The old host becomes a
// guest on the party's permissions.
func (p *Party) TransferHost(member *Member, targetID string) error {
	if err := p.requireHost(member, "Only the host can hand over the party."); err != nil {
		return err
	}
	target, ok := p.Members[targetID]
	if !ok {
		return NewPartyError(404, "not_found", "That listener is no longer in this party.")
	}
	if target == member {
		return NewPartyError(422, "invalid_member", "Choose another listener.")
	}
	member.IsHost = false
	member.Permissions = nil
	target.IsHost = true
	target.Permissions = nil
	p.Touch()
	return nil
}

// SetLocked stops new devices joining. Members already in can still rejoin.
func (p *Party) SetLocked(member *Member, locked bool) error {
	if err := p.requireHost(member, "Only the host can lock the party."); err != nil {
		return err
	}
	p.Locked = locked
	p.Touch()
	return nil
}

// trackEndGraceMs: a device asking for the next song this close to the end of
// the current one is the queue moving on by itself, which every device does
// and which needs no permission.
const trackEndGraceMs = 3000

func (p *Party) trackHasEnded() bool {
	pb := p.Playback
	if pb.Track == nil || pb.Track.DurationMs == nil || *pb.Track.DurationMs <= 0 {
		return false
	}
	return pb.PositionAt(clock.NowMs()) >= *pb.Track.DurationMs-trackEndGraceMs
}

func indexOfVideo(queue []*Track, from int, videoId string) int {
	if from < 0 {
		from = 0
	}
	for i := from; i < len(queue); i++ {
		if queue[i].VideoId == videoId {
			return i
		}
	}
	return -1
}

// isNaturalAdvance: the playing song ran out and the device moved to the one
// queued after it.
func (p *Party) isNaturalAdvance(videoId string) bool {
	pb := p.Playback
	next := pb.QueueIndex + 1
	return p.trackHasEnded() && next >= 1 && next < len(pb.Queue) && pb.Queue[next].VideoId == videoId
}

// changeOfTrack is what moving the party to videoId needs: a song already in
// the queue is a skip, anything else is playing something new.
func (p *Party) changeOfTrack(videoId string) string {
	pb := p.Playback
	if pb.Track != nil && pb.Track.VideoId == videoId {
		return CanPlayback
	}
	if p.isNaturalAdvance(videoId) {
		return ""
	}
	if pb.Track != nil && indexOfVideo(pb.Queue, 0, videoId) >= 0 {
		return CanSkip
	}
	return CanPlayNow
}

// isSubsequence reports whether every id of old appears in next, in order.
func isSubsequence(old, next []string) bool {
	j := 0
	for _, id := range next {
		if j < len(old) && old[j] == id {
			j++
		}
	}
	return j == len(old)
}

func ids(tracks []*Track) []string {
	out := make([]string, len(tracks))
	for i, t := range tracks {
		out[i] = t.VideoId
	}
	return out
}

// Required is the capability an action needs. The apps mirror their own
// player onto the party, so a song added on a phone arrives as a whole new
// queue (setQueue) rather than as queueAdd; this reads what actually changed.
func (p *Party) Required(action string, frame map[string]interface{}) string {
	pb := p.Playback
	switch action {
	case "play", "pause", "seek":
		return CanPlayback
	case "next":
		if next := pb.QueueIndex + 1; next < len(pb.Queue) && p.isNaturalAdvance(pb.Queue[next].VideoId) {
			return ""
		}
		return CanSkip
	case "previous":
		return CanSkip
	case "queueAdd":
		if allAutoplay(frame) && pb.AutoplayEnabled {
			// AutoPlay topping the queue up, from whichever device supplies it.
			return ""
		}
		return CanQueue
	case "queueRemove", "queueClear", "queueMove":
		return CanManage
	case "setTrack":
		track := TrackFromWire(asMap(frame["track"]))
		if track == nil {
			return CanPlayNow
		}
		return p.changeOfTrack(track.VideoId)
	case "setQueue":
		return p.requiredForQueue(frame)
	case "setAutoplay", "setMaxMembers", "kick", "setHostOnlyControl",
		"setGuestPermissions", "setMemberPermissions", "transferHost", "setLocked", "endParty":
		return HostOnly
	}
	return ""
}

func asMap(v interface{}) map[string]interface{} {
	m, _ := v.(map[string]interface{})
	return m
}

func allAutoplay(frame map[string]interface{}) bool {
	items, _ := frame["tracks"].([]interface{})
	if single := asMap(frame["track"]); single != nil {
		items = []interface{}{single}
	}
	if len(items) == 0 {
		return false
	}
	for _, item := range items {
		if t := TrackFromWire(asMap(item)); t == nil || !t.FromAutoplay {
			return false
		}
	}
	return true
}

func (p *Party) requiredForQueue(frame map[string]interface{}) string {
	pb := p.Playback
	raw, _ := frame["queue"].([]interface{})
	next := make([]*Track, 0, len(raw))
	for _, item := range raw {
		if t := TrackFromWire(asMap(item)); t != nil {
			next = append(next, t)
		}
	}
	index := -1
	if n, ok := frame["queueIndex"].(float64); ok {
		index = int(n)
	}
	if pb.Track == nil || index < 0 || index >= len(next) {
		return CanPlayNow
	}
	if next[index].VideoId != pb.Track.VideoId {
		return p.changeOfTrack(next[index].VideoId)
	}
	var oldUpcoming []*Track
	if pb.QueueIndex >= 0 && pb.QueueIndex+1 <= len(pb.Queue) {
		oldUpcoming = pb.Queue[pb.QueueIndex+1:]
	}
	oldIds, newIds := ids(oldUpcoming), ids(next[index+1:])
	if len(oldIds) == len(newIds) && isSubsequence(oldIds, newIds) {
		return "" // the same running order
	}
	if isSubsequence(oldIds, newIds) {
		return CanQueue
	}
	return CanManage
}

// Attribute marks who put each track in the queue. A track already queued
// keeps the name it had; a new one is the sender's. AutoPlay's have none.
func (p *Party) Attribute(member *Member, tracks []*Track) {
	known := make(map[string]*Track, len(p.Playback.Queue))
	for _, t := range p.Playback.Queue {
		if t.AddedBy != nil {
			known[t.VideoId] = t
		}
	}
	for _, t := range tracks {
		if t == nil || t.FromAutoplay {
			continue
		}
		if prior, ok := known[t.VideoId]; ok {
			t.AddedBy, t.AddedByName = prior.AddedBy, prior.AddedByName
			continue
		}
		id, name := member.MemberId, member.DisplayName
		t.AddedBy, t.AddedByName = &id, &name
	}
}
