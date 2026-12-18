package main

import "testing"

func TestStringListSet(t *testing.T) {
	var list stringList
	if err := list.Set(" builtin.core "); err != nil {
		t.Fatalf("Set() error = %v", err)
	}
	if err := list.Set("builtin.dev"); err != nil {
		t.Fatalf("Set() error = %v", err)
	}
	if len(list) != 2 || list[0] != "builtin.core" || list[1] != "builtin.dev" {
		t.Fatalf("list = %v", list)
	}
	if list.String() != "builtin.core,builtin.dev" {
		t.Fatalf("String() = %q", list.String())
	}
	if err := list.Set("   "); err == nil {
		t.Fatal("Set() accepted an empty preset id")
	}
}
