import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {AgentSettings} from '../components/collaboration/agent-settings';
import api from '../lib/api';
vi.mock('../lib/api',()=>({default:{get:vi.fn(),post:vi.fn(),delete:vi.fn()}}));
afterEach(cleanup);beforeEach(()=>{vi.resetAllMocks();vi.mocked(api.get).mockResolvedValue({data:[]});vi.mocked(api.post).mockResolvedValue({data:{id:'key-1',scopes:['scene:read'],sceneIds:[],createdAt:'2026-10-16',revokedAt:null,key:'private-once'}})});
describe('agent settings',()=>{
 it.each([false,true])('issues independent activity scope with scene targeting %s',async targeted=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  fireEvent.click(screen.getByLabelText('Discover this workspace'));
  fireEvent.click(screen.getByLabelText('Read scenes'));
  fireEvent.click(screen.getByLabelText('Read feature activity'));
  if(targeted)fireEvent.click(screen.getByLabelText('Scene one'));
  expect(screen.getByLabelText('Read feature activity')).toBeEnabled();
  expect(screen.getByText(/workspace activity requires an unrestricted key/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['activity:read'],sceneIds:targeted?['scene-1']:[]}));
 });
 it('issues version-only authority for a selected scene',async()=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  fireEvent.click(screen.getByLabelText('Read scenes'));
  fireEvent.click(screen.getByLabelText('Scene one'));
  fireEvent.click(screen.getByLabelText('Read scene version history'));
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','version:read'],sceneIds:['scene-1']}));
 });
 it('offers checkpoint creation as an independent scene-targeted scope',async()=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  fireEvent.click(screen.getByLabelText('Read scenes'));
  fireEvent.click(screen.getByLabelText('Scene one'));
  fireEvent.click(screen.getByLabelText('Create scene checkpoints'));
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','version:manage'],sceneIds:['scene-1']}));
 });
 it('offers destructive checkpoint restore only as its own scene-targeted scope',async()=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  fireEvent.click(screen.getByLabelText('Read scenes'));
  fireEvent.click(screen.getByLabelText('Scene one'));
  fireEvent.click(screen.getByLabelText('Restore scene checkpoints'));
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','version:restore'],sceneIds:['scene-1']}));
 });
 it('issues invitation authority only for a workspace-wide key',async()=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  fireEvent.click(screen.getByLabelText('Manage invitations'));
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','scene:read','workspace:invites:manage'],sceneIds:[]}));
  fireEvent.click(screen.getByLabelText('Scene one'));
  expect(screen.getByLabelText('Manage invitations')).toBeDisabled();
 });
 it('issues a member-management key only for the workspace',async()=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  fireEvent.click(screen.getByLabelText('Manage members'));
  fireEvent.click(screen.getByLabelText('Scene one'));
  expect(screen.getByLabelText('Manage members')).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','scene:read'],sceneIds:['scene-1']}));
 });
 it('offers sharing as an independent scene-targeted scope',async()=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  fireEvent.click(screen.getByLabelText('Scene one'));
  fireEvent.click(screen.getByLabelText('Manage share links'));
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','scene:read','scene:share'],sceneIds:['scene-1']}));
 });
 it('keeps management owner-only',()=>{render(<AgentSettings workspaceId="w" isOwner={false}/>);expect(screen.getByText(/Only workspace owners/)).toBeInTheDocument();expect(api.get).not.toHaveBeenCalled()});
 it('shows a new key once and clears it when dismissed or workspace changes',async()=>{const view=render(<AgentSettings workspaceId="w" isOwner/>);fireEvent.click(screen.getByRole('button',{name:'Create key'}));await screen.findByDisplayValue('private-once');fireEvent.click(screen.getByRole('button',{name:"I've saved this key"}));expect(screen.queryByDisplayValue('private-once')).not.toBeInTheDocument();await waitFor(()=>expect(api.post).toHaveBeenCalled());fireEvent.click(screen.getByRole('button',{name:'Create key'}));await screen.findByDisplayValue('private-once');view.rerender(<AgentSettings workspaceId="other" isOwner/>);expect(screen.queryByDisplayValue('private-once')).not.toBeInTheDocument()});
 it('offers every current collection, folder and duplicate scope for workspace keys',async()=>{
  render(<AgentSettings workspaceId="w" isOwner/>);
  for(const label of ['Read shared collections','Manage shared collections','Manage folders','Copy scenes'])fireEvent.click(screen.getByLabelText(label));
  expect(screen.getByText(/Copy scenes requires Export scenes/)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Create key'})).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Export scenes'));
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','scene:read','collection:read','collection:manage','folder:manage','scene:duplicate','scene:export'],sceneIds:[]}));
 });
 it('removes and disables workspace-wide scopes when limiting a key to a scene',()=>{
  render(<AgentSettings workspaceId="w" isOwner scenes={[{id:'scene-1',title:'Scene one'}]}/>);
  for(const label of ['Read shared collections','Manage shared collections','Manage folders'])fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(screen.getByLabelText('Scene one'));
  for(const label of ['Read shared collections','Manage shared collections','Manage folders','Create scenes'])expect(screen.getByLabelText(label)).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Create key'}));
  expect(api.post).toHaveBeenCalledWith('/workspaces/w/agent-keys',{scopes:['workspace:read','scene:read'],sceneIds:['scene-1']});
 });
});
