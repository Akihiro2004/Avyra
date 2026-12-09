package party

import "testing"

func wireTrack(id string) map[string]interface{} {
	return map[string]interface{}{"videoId": id, "title": id}
}

func wireQueue(ids ...string) []interface{} {
	out := make([]interface{}, len(ids))
	for i, id := range ids {
		out[i] = wireTrack(id)
	}
	return out
}

// A party playing b, with a before it and c, d after.
func playingParty(t *testing.T) (*Party, *Member, *Member) {
	t.Helper()
	p := NewParty("ABCDEF")
	host, _ := p.Join("u1", "d1", "Host", nil, "")
	guest, _ := p.Join("u2", "d2", "Guest", nil, "")
	var tracks []*Track
	for _, id := range []string{"a", "b", "c", "d"} {
		tracks = append(tracks, TrackFromWire(wireTrack(id)))
	}
	p.Playback.SetQueue(&host.MemberId, tracks, 1)
	p.Playback.SetTrack(&host.MemberId, tracks[1], 0, true, nil, nil)
	return p, host, guest
}

func TestRequiredReadsWhatAQueueChangeDoes(t *testing.T) {
	p, _, _ := playingParty(t)
	cases := []struct {
		name  string
		queue []interface{}
		index int
		want  string
	}{
		{"same order", wireQueue("a", "b", "c", "d"), 1, ""},
		{"a song added", wireQueue("a", "b", "c", "x", "d"), 1, CanQueue},
		{"a song removed", wireQueue("a", "b", "d"), 1, CanManage},
		{"reordered", wireQueue("a", "b", "d", "c"), 1, CanManage},
		{"jumped to a queued song", wireQueue("a", "b", "c", "d"), 3, CanSkip},
		{"something new", wireQueue("z", "c", "d"), 0, CanPlayNow},
	}
	for _, c := range cases {
		got := p.Required("setQueue", map[string]interface{}{"queue": c.queue, "queueIndex": float64(c.index)})
		if got != c.want {
			t.Errorf("%s: Required = %q, want %q", c.name, got, c.want)
		}
	}
}

func TestRequiredForTracksAndTransport(t *testing.T) {
	p, _, _ := playingParty(t)
	cases := map[string]struct {
		action string
		frame  map[string]interface{}
		want   string
	}{
		"pause":            {"pause", nil, CanPlayback},
		"next":             {"next", nil, CanSkip},
		"same track again": {"setTrack", map[string]interface{}{"track": wireTrack("b")}, CanPlayback},
		"a queued track":   {"setTrack", map[string]interface{}{"track": wireTrack("d")}, CanSkip},
		"a new track":      {"setTrack", map[string]interface{}{"track": wireTrack("z")}, CanPlayNow},
		"add":              {"queueAdd", map[string]interface{}{"tracks": wireQueue("z")}, CanQueue},
		"remove":           {"queueRemove", map[string]interface{}{"videoId": "c"}, CanManage},
		"lock":             {"setLocked", nil, HostOnly},
		"autoplay":         {"setAutoplay", nil, HostOnly},
	}
	for name, c := range cases {
		if got := p.Required(c.action, c.frame); got != c.want {
			t.Errorf("%s: Required = %q, want %q", name, got, c.want)
		}
	}
}

func TestAutoplayTopUpNeedsNoPermissionWhileAutoplayIsOn(t *testing.T) {
	p, _, _ := playingParty(t)
	auto := wireTrack("r")
	auto["fromAutoplay"] = true
	frame := map[string]interface{}{"tracks": []interface{}{auto}}
	if got := p.Required("queueAdd", frame); got != CanQueue {
		t.Fatalf("AutoPlay off: Required = %q, want queue", got)
	}
	p.Playback.AutoplayEnabled = true
	if got := p.Required("queueAdd", frame); got != "" {
		t.Fatalf("AutoPlay on: Required = %q, want none", got)
	}
}

func TestTheSongEndingMovesOnWithoutPermission(t *testing.T) {
	p, _, _ := playingParty(t)
	duration := int64(200_000)
	p.Playback.Track.DurationMs = &duration
	p.Playback.Pause(nil, &duration)
	if got := p.Required("setTrack", map[string]interface{}{"track": wireTrack("c")}); got != "" {
		t.Fatalf("at the end: Required = %q, want none", got)
	}
	if got := p.Required("next", nil); got != "" {
		t.Fatalf("next at the end: Required = %q, want none", got)
	}
	start := int64(0)
	p.Playback.Pause(nil, &start)
	if got := p.Required("setTrack", map[string]interface{}{"track": wireTrack("c")}); got != CanSkip {
		t.Fatalf("mid-song: Required = %q, want skip", got)
	}
}

func TestGuestPermissionsAndOverrides(t *testing.T) {
	p, host, guest := playingParty(t)
	listen := NoPermissions
	if err := p.SetGuestPermissions(guest, listen); err == nil {
		t.Fatal("a guest changed the party's permissions")
	}
	if err := p.SetGuestPermissions(host, Permissions{Queue: true}); err != nil {
		t.Fatal(err)
	}
	if got := p.PermissionsOf(guest); got.Skip || !got.Queue {
		t.Fatalf("guest = %+v, want queue only", got)
	}
	if p.HostOnlyControl() {
		t.Fatal("a guest who can add songs isn't listen-only")
	}
	dj := AllPermissions
	if err := p.SetMemberPermissions(host, guest.MemberId, &dj); err != nil {
		t.Fatal(err)
	}
	if !p.PermissionsOf(guest).Skip {
		t.Fatal("the override didn't apply")
	}
	if err := p.SetMemberPermissions(host, guest.MemberId, nil); err != nil {
		t.Fatal(err)
	}
	if p.PermissionsOf(guest).Skip {
		t.Fatal("clearing the override left it in place")
	}
	if !p.PermissionsOf(host).PlayNow {
		t.Fatal("the host lost a permission")
	}
}

func TestTransferHostAndLock(t *testing.T) {
	p, host, guest := playingParty(t)
	if err := p.TransferHost(guest, host.MemberId); err == nil {
		t.Fatal("a guest took the party")
	}
	if err := p.TransferHost(host, guest.MemberId); err != nil {
		t.Fatal(err)
	}
	if host.IsHost || !guest.IsHost {
		t.Fatal("the host didn't change")
	}
	if err := p.SetLocked(guest, true); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Join("u3", "d3", "Late", nil, ""); err == nil {
		t.Fatal("a locked party let someone new in")
	}
	if _, err := p.Join("u1", "d1", "Host", nil, host.Token); err != nil {
		t.Fatalf("a member couldn't rejoin a locked party: %v", err)
	}
}

func TestAttributionKeepsWhoQueuedASong(t *testing.T) {
	p, host, guest := playingParty(t)
	added := []*Track{TrackFromWire(wireTrack("x"))}
	p.Attribute(guest, added)
	p.Playback.AddUpcoming(&guest.MemberId, added, false)
	again := []*Track{TrackFromWire(wireTrack("x")), TrackFromWire(wireTrack("y"))}
	p.Attribute(host, again)
	if again[0].AddedByName == nil || *again[0].AddedByName != "Guest" {
		t.Fatal("a queued song lost who added it")
	}
	if again[1].AddedByName == nil || *again[1].AddedByName != "Host" {
		t.Fatal("a new song wasn't credited to its sender")
	}
}
